'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')

const {
  diffLines, stats, createPatch, applyPatch, merge3,
  diffLinesAsync, statsAsync, createPatchAsync, applyPatchAsync, merge3Async,
  isBinary, Differ
} = require('..')

const pairs = [
  ['a\nb\nc\n', 'a\nx\nc\nd\n'],
  ['', 'first\nsecond\n'],
  ['first\nsecond\n', ''],
  ['', 'no newline'],
  ['a\nb', 'a\nb\n'],
  ['a\nb\n', 'a\nb'],
  ['one\r\ntwo\r\nthree\r\n', 'one\r\n2\r\nthree\r\nfour\r\n'],
  ['one\r\ntwo\r\n', 'one\ntwo\n'],
  ['héllo\nwörld 👋\n', 'héllo\nwörld 🌍\n'],
  [Array.from({ length: 400 }, (_, i) => `line ${i}`).join('\n') + '\n',
    Array.from({ length: 400 }, (_, i) => (i % 37 === 0 ? `changed ${i}` : `line ${i}`)).join('\n') + '\n']
]

test('diffLines returns maximal runs with 0-based line ranges', () => {
  assert.deepEqual(diffLines('a\nb\nc\n', 'a\nx\nc\nd\n'), [
    { type: 'equal', oldStart: 0, oldLines: 1, newStart: 0, newLines: 1 },
    { type: 'delete', oldStart: 1, oldLines: 1, newStart: 1, newLines: 0 },
    { type: 'insert', oldStart: 2, oldLines: 0, newStart: 1, newLines: 1 },
    { type: 'equal', oldStart: 2, oldLines: 1, newStart: 2, newLines: 1 },
    { type: 'insert', oldStart: 3, oldLines: 0, newStart: 3, newLines: 1 }
  ])
  assert.deepEqual(diffLines('', ''), [])
  assert.deepEqual(diffLines('same\n', 'same\n'), [
    { type: 'equal', oldStart: 0, oldLines: 1, newStart: 0, newLines: 1 }
  ])
})

test('diffLines with lines rebuilds both texts', () => {
  for (const [a, b] of pairs) {
    const edits = diffLines(a, b, { lines: true })
    const oldText = edits.filter((e) => e.type !== 'insert')
    const newText = edits.filter((e) => e.type !== 'delete')
    // Equal runs carry the new lines, which are the old ones byte for byte.
    assert.equal(oldText.flatMap((e) => e.lines).join(''), a)
    assert.equal(newText.flatMap((e) => e.lines).join(''), b)
    assert.equal(edits.reduce((n, e) => n + e.oldLines, 0), oldText.reduce((n, e) => n + e.lines.length, 0))
  }
})

test('diffLines accepts bytes and returns byte lines for them', () => {
  const edits = diffLines(Buffer.from('a\nb\n'), new Uint8Array(Buffer.from('a\nc\n')).buffer, { lines: true })
  assert.deepEqual(edits.map((e) => e.type), ['equal', 'delete', 'insert'])
  assert.ok(Buffer.isBuffer(edits[1].lines[0]))
  assert.equal(edits[2].lines[0].toString(), 'c\n')
  // Bytes that are not UTF-8 are compared as they are.
  assert.deepEqual(
    diffLines(Buffer.from([0xff, 0x0a, 0xfe, 0x0a]), Buffer.from([0xff, 0x0a])).map((e) => e.type),
    ['equal', 'delete']
  )
})

test('diffLines can ignore whitespace and case', () => {
  const a = 'Alpha\nbeta  \n  gamma delta\n'
  const b = 'alpha\nbeta\n gamma   delta\n'
  const types = (options) => [...new Set(diffLines(a, b, options).map((e) => e.type))]
  assert.deepEqual(types(), ['delete', 'insert'])
  assert.deepEqual(types({ ignoreCase: true, ignoreWhitespace: 'change' }), ['equal'])
  assert.deepEqual(types({ ignoreCase: true, ignoreWhitespace: 'all' }), ['equal'])
  assert.notDeepEqual(types({ ignoreCase: true, ignoreWhitespace: 'trailing' }), ['equal'])
  assert.deepEqual(diffLines('a\nb\n', 'a\nc\n', { minimal: true }).map((e) => e.type), ['equal', 'delete', 'insert'])
})

test('stats counts lines', () => {
  assert.deepEqual(stats('a\nb\nc\n', 'a\nx\nc\nd\n'), { insertions: 2, deletions: 1, unchanged: 2 })
  assert.deepEqual(stats('same\n', 'same\n'), { insertions: 0, deletions: 0, unchanged: 1 })
  // A line with and without its newline are different lines.
  assert.deepEqual(stats('a\nb', 'a\nb\n'), { insertions: 1, deletions: 1, unchanged: 1 })
})

test('createPatch writes a unified patch', () => {
  assert.equal(
    createPatch('a\nb\nc\n', 'a\nx\nc\nd', { oldLabel: 'old.txt', newLabel: 'new.txt' }),
    '--- old.txt\n+++ new.txt\n@@ -1,3 +1,4 @@\n a\n-b\n+x\n c\n+d\n\\ No newline at end of file\n'
  )
  assert.equal(createPatch('a\nb\nc\n', 'a\nB\nc\n', { context: 0 }), '--- a\n+++ b\n@@ -2 +2 @@\n-b\n+B\n')
  assert.equal(createPatch('same\n', 'same\n'), '')
  assert.ok(Buffer.isBuffer(createPatch(Buffer.from('a\n'), 'b\n')))
})

test('applyPatch reverses createPatch', () => {
  for (const [a, b] of pairs) {
    for (const context of [0, 1, 3]) {
      assert.equal(applyPatch(a, createPatch(a, b, { context })), b)
    }
    const bytes = applyPatch(Buffer.from(a), createPatch(a, b))
    assert.ok(Buffer.isBuffer(bytes))
    assert.equal(bytes.toString(), b)
  }
})

test('applyPatch round trips bytes that are not UTF-8', () => {
  const a = Buffer.from([0x61, 0x0a, 0xff, 0xfe, 0x0a, 0x62, 0x0a])
  const b = Buffer.from([0x61, 0x0a, 0xfd, 0x0a, 0x62, 0x0a])
  assert.deepEqual(applyPatch(a, createPatch(a, b)), b)
})

test('applyPatch throws when the patch does not apply', () => {
  const patch = createPatch('a\nb\nc\n', 'a\nx\nc\n')
  assert.throws(() => applyPatch('a\nother\nc\n', patch), (err) => {
    assert.equal(err.code, 'ERR_DIFF_MISMATCH')
    assert.equal(err.line, 5)
    assert.match(err.message, /does not match the base at patch line 5/)
    return true
  })
  assert.throws(() => applyPatch('a\n', 'this is not a patch'), { code: 'ERR_DIFF_NOT_A_PATCH' })
  assert.throws(() => applyPatch('a\n', ''), { code: 'ERR_DIFF_NOT_A_PATCH' })
  assert.throws(() => applyPatch('a\n', '--- a\n+++ b\n@@ nonsense @@\n-a\n+b\n'), { code: 'ERR_DIFF_BAD_HUNK' })
  assert.throws(() => applyPatch('a\nb\nc\n', patch + patch), { code: 'ERR_DIFF_MULTI_FILE' })
})

test('merge3 merges changes that do not overlap', () => {
  const base = 'one\ntwo\nthree\nfour\nfive\n'
  const ours = 'ONE\ntwo\nthree\nfour\nfive\n'
  const theirs = 'one\ntwo\nthree\nfour\nfive\nsix\n'
  assert.deepEqual(merge3(base, ours, theirs), { text: 'ONE\ntwo\nthree\nfour\nfive\nsix\n', conflicts: 0 })
  assert.deepEqual(merge3(base, base, theirs), { text: theirs, conflicts: 0 })
  assert.deepEqual(merge3(base, ours, ours), { text: ours, conflicts: 0 })
})

test('merge3 marks conflicts', () => {
  const base = 'a\nb\nc\n'
  const ours = 'a\nours\nc\n'
  const theirs = 'a\ntheirs\nc\n'
  assert.deepEqual(merge3(base, ours, theirs), {
    text: 'a\n<<<<<<<\nours\n=======\ntheirs\n>>>>>>>\nc\n',
    conflicts: 1
  })
  assert.deepEqual(
    merge3(base, ours, theirs, { style: 'diff3', baseLabel: 'base', oursLabel: 'HEAD', theirsLabel: 'feature' }),
    {
      text: 'a\n<<<<<<< HEAD\nours\n||||||| base\nb\n=======\ntheirs\n>>>>>>> feature\nc\n',
      conflicts: 1
    }
  )
  assert.equal(merge3(base, ours, theirs, { markerSize: 3 }).text, 'a\n<<<\nours\n===\ntheirs\n>>>\nc\n')
  assert.equal(
    merge3('a\r\nb\r\n', 'a\r\nours\r\n', 'a\r\ntheirs\r\n').text,
    'a\r\n<<<<<<<\r\nours\r\n=======\r\ntheirs\r\n>>>>>>>\r\n'
  )
  const bytes = merge3(Buffer.from(base), ours, theirs)
  assert.ok(Buffer.isBuffer(bytes.text))
  assert.equal(bytes.conflicts, 1)
})

test('isBinary tells binary data from text', () => {
  assert.equal(isBinary('plain text\n'), false)
  assert.equal(isBinary(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01])), true)
})

test('Differ compares revisions against one base', () => {
  const base = pairs[9][0]
  const differ = new Differ(base)
  for (const revision of [pairs[9][1], base, '', base + 'more\n', base.replace('line 5\n', '')]) {
    assert.deepEqual(differ.diffLines(revision), diffLines(base, revision))
    assert.deepEqual(differ.diffLines(revision, { lines: true }), diffLines(base, revision, { lines: true }))
  }
  assert.deepEqual(differ.diffLines('x\n', { minimal: true }).map((e) => e.type), ['delete', 'insert'])
})

test('many Differ instances can be alive at once', () => {
  const live = []
  for (let i = 0; i < 70000; i++) live.push(new Differ(`${i}\n`))
  assert.deepEqual(live[69999].diffLines('69999\n').map((e) => e.type), ['equal'])
  assert.deepEqual(live[0].diffLines('1\n').map((e) => e.type), ['delete', 'insert'])
})

test('arguments are validated', () => {
  assert.throws(() => diffLines(1, 'a'), { name: 'TypeError', message: /oldText must be a string/ })
  assert.throws(() => diffLines('a', null), { name: 'TypeError', message: /newText/ })
  assert.throws(() => diffLines('a', 'b', 'fast'), { name: 'TypeError', message: /options must be an object/ })
  assert.throws(() => diffLines('a', 'b', { ignoreWhitespace: 'some' }), { name: 'TypeError', message: /ignoreWhitespace/ })
  assert.throws(() => diffLines('a', 'b', { minimal: 1 }), { name: 'TypeError', message: /minimal/ })
  assert.throws(() => createPatch('a', 'b', { context: -1 }), { name: 'TypeError', message: /context/ })
  assert.throws(() => createPatch('a', 'b', { oldLabel: 1 }), { name: 'TypeError', message: /oldLabel/ })
  assert.throws(() => applyPatch('a'), { name: 'TypeError', message: /patch/ })
  assert.throws(() => merge3('a', 'b'), { name: 'TypeError', message: /theirs/ })
  assert.throws(() => merge3('a', 'b', 'c', { style: 'union' }), { name: 'TypeError', message: /style/ })
  assert.throws(() => merge3('a', 'b', 'c', { markerSize: 0 }), { name: 'TypeError', message: /markerSize/ })
  assert.throws(() => merge3('a', 'b', 'c', { eol: '\r' }), { name: 'TypeError', message: /eol/ })
  assert.throws(() => new Differ(), { name: 'TypeError', message: /base/ })
})

test('the asynchronous functions give the same results as the synchronous ones', async () => {
  const a = 'one\ntwo\nthree\nfour\n'
  const b = 'one\nTWO\nthree\nfive\nsix\n'
  assert.deepEqual(await diffLinesAsync(a, b), diffLines(a, b))
  assert.deepEqual(await diffLinesAsync(a, b, { lines: true }), diffLines(a, b, { lines: true }))
  assert.deepEqual(await diffLinesAsync(a, b, { ignoreCase: true, minimal: true }), diffLines(a, b, { ignoreCase: true, minimal: true }))
  assert.deepEqual(await statsAsync(a, b), stats(a, b))
  const patch = await createPatchAsync(a, b, { oldLabel: 'old', newLabel: 'new', context: 1 })
  assert.equal(patch, createPatch(a, b, { oldLabel: 'old', newLabel: 'new', context: 1 }))
  assert.equal(await applyPatchAsync(a, patch), b)
  assert.deepEqual(await applyPatchAsync(Buffer.from(a), patch), Buffer.from(b))
  const theirs = 'zero\none\ntwo\nthree\nfour\n'
  assert.deepEqual(await merge3Async(a, b, theirs), merge3(a, b, theirs))
  assert.deepEqual(await merge3Async(a, b, 'one\n2\nthree\nfour\n', { style: 'diff3' }), merge3(a, b, 'one\n2\nthree\nfour\n', { style: 'diff3' }))
})

test('asynchronous calls return before the work is done and can overlap', async () => {
  const texts = Array.from({ length: 32 }, (_, i) => Array.from({ length: 200 }, (_, k) => `line ${k % (i + 2)}\n`).join(''))
  const base = texts[0]
  let ticks = 0
  const pending = Promise.all(texts.map((text) => createPatchAsync(base, text)))
  setImmediate(() => ticks++)
  const patches = await pending
  assert.equal(ticks, 1)
  patches.forEach((patch, i) => assert.equal(patch, createPatch(base, texts[i])))
})

test('the asynchronous functions reject where the synchronous ones throw', async () => {
  const patch = createPatch('a\nb\nc\n', 'a\nx\nc\n')
  await assert.rejects(applyPatchAsync('a\nother\nc\n', patch), {
    code: 'ERR_DIFF_MISMATCH',
    line: 5,
    message: 'Cannot apply patch: the patch does not match the base at patch line 5'
  })
  await assert.rejects(applyPatchAsync('a\n', ''), (err) => {
    assert.equal(err.code, 'ERR_DIFF_NOT_A_PATCH')
    assert.equal(err.message, 'Cannot apply patch: not a unified patch: it has no hunk')
    assert.equal(err.line, undefined)
    return true
  })
  await assert.rejects(applyPatchAsync('a\n', '--- a\n+++ b\n@@ nonsense @@\n-a\n+b\n'), { code: 'ERR_DIFF_BAD_HUNK' })
  await assert.rejects(applyPatchAsync('a\nb\nc\n', patch + patch), { code: 'ERR_DIFF_MULTI_FILE' })
  // Bad arguments reject too, instead of throwing from the call.
  await assert.rejects(applyPatchAsync('a'), { name: 'TypeError', message: /patch/ })
  await assert.rejects(diffLinesAsync('a', 'b', { minimal: 1 }), TypeError)
  await assert.rejects(merge3Async('a', 'b', 'c', { style: 'nope' }), TypeError)
})

test('applyPatch errors keep their messages', () => {
  const patch = createPatch('a\nb\nc\n', 'a\nx\nc\n')
  assert.throws(() => applyPatch('a\n', 'nope'), { message: 'Cannot apply patch: not a unified patch: it has no hunk' })
  assert.throws(() => applyPatch('a\n', '--- a\n+++ b\n@@ nonsense @@\n-a\n+b\n'), { message: /^Cannot apply patch: malformed hunk at patch line \d+$/ })
  assert.throws(() => applyPatch('a\nb\nc\n', patch + patch), { message: /^Cannot apply patch: the patch covers more than one file at patch line \d+$/ })
})
