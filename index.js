'use strict'

const binding = require('./binding.js')

const TYPES = ['equal', 'delete', 'insert']
const WHITESPACE = ['none', 'trailing', 'change', 'all']
const STYLES = ['merge', 'diff3', 'zdiff3']
const EOLS = ['auto', '\n', '\r\n']

function objectOf (options) {
  if (options === undefined) return {}
  if (options === null || typeof options !== 'object') {
    throw new TypeError('options must be an object')
  }
  return options
}

function oneOf (name, value, allowed, fallback) {
  if (value === undefined) return fallback
  if (!allowed.includes(value)) {
    throw new TypeError(`${name} must be one of ${allowed.map((v) => JSON.stringify(v)).join(', ')}`)
  }
  return value
}

function booleanOf (name, value, fallback) {
  if (value === undefined) return fallback
  if (typeof value !== 'boolean') throw new TypeError(`${name} must be a boolean`)
  return value
}

function integerOf (name, value, min, max, fallback) {
  if (value === undefined) return fallback
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new TypeError(`${name} must be an integer between ${min} and ${max}`)
  }
  return value
}

function labelOf (name, value, fallback) {
  if (value === undefined) return fallback
  if (typeof value !== 'string') throw new TypeError(`${name} must be a string`)
  return value
}

// Text is compared as its UTF-8 bytes.
function bytesOf (name, value) {
  if (typeof value === 'string') return Buffer.from(value, 'utf8')
  if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength)
  if (value instanceof ArrayBuffer) return Buffer.from(value)
  throw new TypeError(`${name} must be a string, a TypedArray or an ArrayBuffer`)
}

// Results are strings when every input was one, and Buffers otherwise.
function resultOf (data, inputs) {
  return inputs.every((input) => typeof input === 'string') ? data.toString('utf8') : data
}

// The lines of `bytes`, each with its line ending, as byte offsets.
function lineStarts (bytes) {
  const starts = [0]
  let at = bytes.indexOf(10)
  while (at !== -1) {
    starts.push(at + 1)
    at = bytes.indexOf(10, at + 1)
  }
  if (starts[starts.length - 1] === bytes.length) starts.pop()
  starts.push(bytes.length)
  return starts
}

function linesOf (bytes, starts, asText, from, count) {
  const out = new Array(count)
  for (let i = 0; i < count; i++) {
    const line = bytes.subarray(starts[from + i], starts[from + i + 1])
    out[i] = asText ? line.toString('utf8') : Buffer.from(line)
  }
  return out
}

function editsOf (packed, withLines) {
  const edits = new Array(packed.length / 5)
  for (let i = 0, k = 0; i < packed.length; i += 5, k++) {
    const edit = {
      type: TYPES[packed[i]],
      oldStart: packed[i + 1],
      oldLines: packed[i + 2],
      newStart: packed[i + 3],
      newLines: packed[i + 4]
    }
    if (withLines !== undefined) {
      const { oldBytes, oldStarts, oldText, newBytes, newStarts, newText } = withLines()
      edit.lines = edit.type === 'delete'
        ? linesOf(oldBytes, oldStarts(), oldText, edit.oldStart, edit.oldLines)
        : linesOf(newBytes, newStarts(), newText, edit.newStart, edit.newLines)
    }
    edits[k] = edit
  }
  return edits
}

function once (fn) {
  let value
  return () => (value === undefined ? (value = fn()) : value)
}

function lineSource (oldInput, oldBytes, newInput, newBytes) {
  const source = {
    oldBytes,
    newBytes,
    oldText: typeof oldInput === 'string',
    newText: typeof newInput === 'string',
    oldStarts: once(() => lineStarts(oldBytes)),
    newStarts: once(() => lineStarts(newBytes))
  }
  return () => source
}

// Finishes a native call, synchronous or not.
function settle (result, finish, failed) {
  if (!(result instanceof Promise)) return finish(result)
  return result.then(finish, failed)
}

function diffLinesWith (plain, folded, oldText, newText, options) {
  const a = bytesOf('oldText', oldText)
  const b = bytesOf('newText', newText)
  options = objectOf(options)
  const whitespace = oneOf('ignoreWhitespace', options.ignoreWhitespace, WHITESPACE, 'none')
  const ignoreCase = booleanOf('ignoreCase', options.ignoreCase, false)
  const minimal = booleanOf('minimal', options.minimal, false)
  const lines = booleanOf('lines', options.lines, false)
  const packed = whitespace === 'none' && !ignoreCase && !minimal
    ? plain(a, b)
    : folded(a, b, WHITESPACE.indexOf(whitespace), ignoreCase, minimal)
  return settle(packed, (packed) => editsOf(packed, lines ? lineSource(oldText, a, newText, b) : undefined))
}

function statsWith (native, oldText, newText) {
  const counts = native(bytesOf('oldText', oldText), bytesOf('newText', newText))
  return settle(counts, ([insertions, deletions, unchanged]) => ({ insertions, deletions, unchanged }))
}

function createPatchWith (native, oldText, newText, options) {
  const a = bytesOf('oldText', oldText)
  const b = bytesOf('newText', newText)
  options = objectOf(options)
  const oldLabel = Buffer.from(labelOf('oldLabel', options.oldLabel, 'a'), 'utf8')
  const newLabel = Buffer.from(labelOf('newLabel', options.newLabel, 'b'), 'utf8')
  const context = integerOf('context', options.context, 0, 0xffffffff, 3)
  return settle(native(a, b, oldLabel, newLabel, context), (data) => resultOf(data, [oldText, newText]))
}

// Native failures carry a code and a message that ends with the 1-based
// line of the patch, when the problem has one; see src/lib.blood.
function patchFailed (err) {
  if (typeof err.code === 'string' && err.code.startsWith('ERR_DIFF_')) {
    const where = / at patch line (\d+)$/.exec(err.message)
    if (where) err.line = Number(where[1])
  }
  throw err
}

function applyPatchWith (native, base, patch) {
  const a = bytesOf('base', base)
  const b = bytesOf('patch', patch)
  let result
  try {
    result = native(a, b)
  } catch (err) {
    patchFailed(err)
  }
  return settle(result, (data) => resultOf(data, [base]), patchFailed)
}

function merge3With (native, base, ours, theirs, options) {
  const o = bytesOf('base', base)
  const a = bytesOf('ours', ours)
  const b = bytesOf('theirs', theirs)
  options = objectOf(options)
  const style = oneOf('style', options.style, STYLES, 'merge')
  const markerSize = integerOf('markerSize', options.markerSize, 1, 64, 7)
  const eol = oneOf('eol', options.eol, EOLS, 'auto')
  const merged = native(
    o, a, b, STYLES.indexOf(style), markerSize,
    labelOf('baseLabel', options.baseLabel, ''),
    labelOf('oursLabel', options.oursLabel, ''),
    labelOf('theirsLabel', options.theirsLabel, ''),
    eol === 'auto' ? '' : eol
  )
  return settle(merged, (merged) => ({ text: resultOf(merged.data, [base, ours, theirs]), conflicts: merged.conflicts }))
}

const diffLines = (oldText, newText, options) => diffLinesWith(binding.lines, binding.lines_with, oldText, newText, options)
const stats = (oldText, newText) => statsWith(binding.counts, oldText, newText)
const createPatch = (oldText, newText, options) => createPatchWith(binding.unified, oldText, newText, options)
const applyPatch = (base, patch) => applyPatchWith(binding.apply, base, patch)
const merge3 = (base, ours, theirs, options) => merge3With(binding.merge, base, ours, theirs, options)

// The asynchronous forms reject where the synchronous ones throw, bad arguments included.
const diffLinesAsync = async (oldText, newText, options) => diffLinesWith(binding.lines_async, binding.lines_with_async, oldText, newText, options)
const statsAsync = async (oldText, newText) => statsWith(binding.counts_async, oldText, newText)
const createPatchAsync = async (oldText, newText, options) => createPatchWith(binding.unified_async, oldText, newText, options)
const applyPatchAsync = async (base, patch) => applyPatchWith(binding.apply_async, base, patch)
const merge3Async = async (base, ours, theirs, options) => merge3With(binding.merge_async, base, ours, theirs, options)

function isBinary (data) {
  return binding.binary(bytesOf('data', data))
}

class Differ {
  #native
  #base
  #bytes

  constructor (base) {
    this.#bytes = bytesOf('base', base)
    this.#base = base
    this.#native = new binding.Differ(this.#bytes)
  }

  diffLines (revision, options) {
    const b = bytesOf('revision', revision)
    options = objectOf(options)
    const minimal = booleanOf('minimal', options.minimal, false)
    const lines = booleanOf('lines', options.lines, false)
    const packed = this.#native.lines(b, minimal)
    return editsOf(packed, lines ? lineSource(this.#base, this.#bytes, revision, b) : undefined)
  }
}

module.exports = {
  diffLines,
  stats,
  createPatch,
  applyPatch,
  merge3,
  diffLinesAsync,
  statsAsync,
  createPatchAsync,
  applyPatchAsync,
  merge3Async,
  isBinary,
  Differ
}
module.exports.default = module.exports
