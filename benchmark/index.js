'use strict'

// Diffs two revisions of a generated source file with diff-blood and the
// `diff` package. Run with `npm run bench` after `npm run build`.

const jsdiff = require('diff')

const { diffLines, createPatch, Differ } = require('..')

const lines = Array.from({ length: 5000 }, (_, i) => `const value${i} = compute(${i}, "${(i * 7919).toString(36)}")`)
const oldText = lines.join('\n') + '\n'
const newText = lines
  .map((line, i) => (i % 97 === 0 ? line.replace('compute', 'derive') : line))
  .filter((_, i) => i % 211 !== 0)
  .join('\n') + '\n// trailer\n'
const differ = new Differ(oldText)

const contenders = {
  'diff-blood diffLines': () => diffLines(oldText, newText),
  'diff-blood Differ': () => differ.diffLines(newText),
  'diff diffLines': () => jsdiff.diffLines(oldText, newText),
  'diff-blood createPatch': () => createPatch(oldText, newText),
  'diff createPatch': () => jsdiff.createPatch('file', oldText, newText)
}

function measure (fn) {
  for (let i = 0; i < 20; i++) fn()
  const iterations = 200
  const start = process.hrtime.bigint()
  for (let i = 0; i < iterations; i++) fn()
  const seconds = Number(process.hrtime.bigint() - start) / 1e9
  return iterations / seconds
}

console.log(`input: ${Buffer.byteLength(oldText)} bytes, ${lines.length} lines`)
for (const [name, fn] of Object.entries(contenders)) {
  console.log(`${name.padEnd(24)} ${measure(fn).toFixed(0).padStart(7)} ops/s`)
}
