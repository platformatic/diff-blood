# diff-blood

Line diffs, unified patches and three-way merges for Node.js. It wraps [`diff`](https://github.com/anomalyco/blood/tree/dev/pkg/diff), the diff package of the [Blood](https://github.com/anomalyco/blood) language, as a native addon built with [napi-blood](https://github.com/platformatic/napi-blood).

- Line diffs as runs of kept, removed and added lines.
- Unified patches that `patch` and `git apply` read, and a strict applier for them.
- Three-way merges with `merge`, `diff3` and `zdiff3` conflict styles.
- Text or bytes: strings, `Buffer`, `TypedArray` and `ArrayBuffer` are accepted everywhere.

> **Status:** experimental. Blood is pre-alpha.

## Install

```sh
npm install diff-blood
```

Prebuilt binaries are provided for Linux x64 (glibc) and macOS arm64. On other platforms, [build from source](#build-from-source).

## Usage

```js
const { diffLines, createPatch, applyPatch, merge3 } = require('diff-blood')

diffLines('a\nb\nc\n', 'a\nB\nc\n')
// [
//   { type: 'equal',  oldStart: 0, oldLines: 1, newStart: 0, newLines: 1 },
//   { type: 'delete', oldStart: 1, oldLines: 1, newStart: 1, newLines: 0 },
//   { type: 'insert', oldStart: 2, oldLines: 0, newStart: 1, newLines: 1 },
//   { type: 'equal',  oldStart: 2, oldLines: 1, newStart: 2, newLines: 1 }
// ]

const patch = createPatch('a\nb\nc\n', 'a\nB\nc\n', { oldLabel: 'old.txt', newLabel: 'new.txt' })
// '--- old.txt\n+++ new.txt\n@@ -1,3 +1,3 @@\n a\n-b\n+B\n c\n'

applyPatch('a\nb\nc\n', patch)
// 'a\nB\nc\n'

merge3('a\nb\nc\n', 'A\nb\nc\n', 'a\nb\nC\n')
// { text: 'A\nb\nC\n', conflicts: 0 }
```

ES modules work too: `import { diffLines } from 'diff-blood'`.

## API

Every text argument is a string, a `Buffer`, a `TypedArray` or an `ArrayBuffer`. A string is compared as its UTF-8 bytes. Functions that return text return a string when every text argument was a string, and a `Buffer` otherwise.

### `diffLines(oldText, newText, [options])`

Returns the edits that turn `oldText` into `newText`, in order. Each edit is one run of lines:

| Property | Meaning |
| --- | --- |
| `type` | `'equal'`, `'delete'` or `'insert'`. |
| `oldStart`, `oldLines` | 0-based first line and number of lines in the old text. `oldLines` is `0` for an `'insert'`. |
| `newStart`, `newLines` | The same for the new text. `newLines` is `0` for a `'delete'`. |
| `lines` | Only with the `lines` option: the lines of the run, each with its line ending. The old lines for a `'delete'`, the new lines otherwise. |

The edits cover both texts completely. A changed block is one `'delete'` followed by one `'insert'`.

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `ignoreWhitespace` | `'none'`, `'trailing'`, `'change'`, `'all'` | `'none'` | Whitespace to ignore when comparing lines: at the end of a line, also changes in its amount elsewhere, or all of it. These are `-Z`, `-b` and `-w` of GNU `diff`. |
| `ignoreCase` | `boolean` | `false` | Ignore the case of ASCII letters. |
| `minimal` | `boolean` | `false` | Search for the shortest script. Can take quadratic time. |
| `lines` | `boolean` | `false` | Add `lines` to every edit. Strings for string input, `Buffer`s otherwise. |

Without `lines`, only numbers cross from native code, which is the fast path. Use the ranges to slice your own copy of the text.

### `stats(oldText, newText)`

Returns `{ insertions, deletions, unchanged }`, counted in lines.

### `createPatch(oldText, newText, [options])`

Returns a unified patch. When the texts are identical the patch is empty.

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `oldLabel` | `string` | `'a'` | Label of the `---` line. |
| `newLabel` | `string` | `'b'` | Label of the `+++` line. |
| `context` | non-negative integer | `3` | Unchanged lines around each change. |

Lines are copied byte for byte, and a text whose last line has no newline gets the `\ No newline at end of file` marker.

### `applyPatch(base, patch)`

Applies a unified patch for one file and returns the result. The patch must match exactly: context and removed lines are compared byte for byte at the line numbers the patch names, with no fuzz and no offset search. Nothing is returned for a patch that applies only in part.

On failure it throws an `Error` with a `code`, and with `line`, the 1-based line of the patch, when the problem has one:

| `code` | Meaning |
| --- | --- |
| `ERR_DIFF_NOT_A_PATCH` | The patch has no hunk. This includes the empty patch `createPatch` returns for identical texts. |
| `ERR_DIFF_BAD_HUNK` | A hunk header or a hunk line is malformed. |
| `ERR_DIFF_MISMATCH` | A context or removed line differs from the base. |
| `ERR_DIFF_MULTI_FILE` | The patch has a second file header. |

`applyPatch(a, createPatch(a, b))` returns `b` whenever `a` and `b` differ, including for CRLF files and files without a final newline.

### `merge3(base, ours, theirs, [options])`

Merges two sets of changes to `base`, line by line, and returns `{ text, conflicts }`. Where both sides changed the same lines differently, `text` has conflict markers and `conflicts` counts them.

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `style` | `'merge'`, `'diff3'`, `'zdiff3'` | `'merge'` | `'merge'` writes both sides. `'diff3'` adds the base. `'zdiff3'` also moves the lines both sides agree on out of the conflict. |
| `markerSize` | integer, 1 to 64 | `7` | Length of the conflict markers. |
| `oursLabel`, `baseLabel`, `theirsLabel` | `string` | `''` | Text after the `<<<<<<<`, `\|\|\|\|\|\|\|` and `>>>>>>>` markers. |
| `eol` | `'auto'`, `'\n'`, `'\r\n'` | `'auto'` | Line ending of the markers. `'auto'` takes it from the inputs. |

### Asynchronous functions

`diffLinesAsync`, `statsAsync`, `createPatchAsync`, `applyPatchAsync` and `merge3Async` take the same arguments as the functions above and return a `Promise` for the same result. The work runs on a thread of the libuv pool, so the event loop keeps running.

```js
const { createPatchAsync } = require('diff-blood')

const patch = await createPatchAsync(oldText, newText)
```

- The inputs are copied before the call returns.
- Errors reject the promise, bad arguments included. `applyPatchAsync` rejects with the errors `applyPatch` throws.
- The pool has four threads by default. Set `UV_THREADPOOL_SIZE` before Node.js starts to change it.

`isBinary` and `Differ` are synchronous only.

### `isBinary(data)`

Returns whether the data looks like a binary file rather than text, the check a diff tool makes before printing "Binary files differ".

### `new Differ(base)`

Keeps a base text for comparing many revisions against it, which avoids copying and indexing the base again for every call.

- `diffLines(revision, [options])` returns the same edits as `diffLines(base, revision)`. Options are `minimal` and `lines`.

```js
const { Differ } = require('diff-blood')

const differ = new Differ(savedText)
editor.on('change', (text) => render(differ.diffLines(text)))
```

## Limits

- Everything is line based. There is no word or character diff.
- A line ends at `\n`. `\r\n` is not treated specially, so a file converted from LF to CRLF differs on every line; `ignoreWhitespace: 'trailing'` hides that in `diffLines`. A last line with a newline and the same line without one are different lines.
- Strings are converted to UTF-8, and lone surrogates become U+FFFD on the way. Bytes that are not UTF-8 are compared as they are, but turn into U+FFFD if you ask for a string result, so pass `Buffer`s for such data.
- `ignoreCase` folds ASCII letters only. The whitespace and case options apply to `diffLines`; `createPatch` and `Differ` always compare exactly.
- `applyPatch` handles one file per patch and does not apply with fuzz.
- On very large or very different inputs the default search gives up on finding a short script and replaces whole ranges. The result is still a correct diff. Use `minimal` for the shortest one.
- The synchronous functions block the event loop while they run. Use the asynchronous forms for large inputs on a server.
- The whole input and output of a call cross the JavaScript boundary as copies. A `Differ` keeps its own copy of the base.
- There are no prebuilt binaries for Windows, Linux arm64, musl or Intel Macs.

## Build from source

You need Node.js 22.13 or later, a C compiler, and the Blood toolchain:

```sh
curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh && sh install.sh --version 0.0.26
export PATH="$HOME/.blood/bin:$PATH"

npm install
blood pkg fetch
npm run build
npm test
```

`blood pkg fetch` downloads the `diff` package pinned in `package.lock`. `npm run build` compiles `src/lib.blood` to `diff-blood.<platform>.node` and generates `binding.js`, the loader that `index.js` wraps.

## Benchmark

`npm run bench` diffs two revisions of a generated 5,000-line file with diff-blood and [diff](https://github.com/kpdecker/jsdiff). The two libraries return different shapes, and `diff` builds the text of every change while diff-blood returns line ranges, so treat the result as an indication.

## How it works

- `src/lib.blood` exports seven functions and one class with napi-blood's derives, six of the functions also in an asynchronous form. Edit lists cross as flat arrays of numbers, five per edit, and `index.js` turns them into objects.
- `src/napi_generated.blood` is the Node-API registration, generated by `napi-blood build`. It is committed; do not edit it.
- `napi/` is the napi-blood runtime, vendored.
- `apply` declares its failures as a `DiffError` enum. napi-blood throws each variant with its own `code` and message, and `index.js` reads `line` from the end of the message.
- `index.js` validates arguments, converts text to bytes and back, and attaches lines on request.
- `diff` also declares C entry points of its own (`blood_diff_*`), which is why `package.blood` grants it `allow_ffi` and `allow_callbacks`. The addon does not export or use them.

## Releasing

See [RELEASING.md](RELEASING.md).

## License

MIT
