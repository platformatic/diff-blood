/** Text as a string, compared as its UTF-8 bytes, or the bytes themselves. */
export type Input = string | ArrayBufferView | ArrayBuffer

/** A string when every content argument was a string, otherwise a `Buffer`. */
export type Output<T extends Input> = T extends string ? string : Buffer

/**
 * One maximal run of lines that is kept, removed or added. Line numbers are
 * 0-based. A `'delete'` has `newLines === 0` and an `'insert'` has
 * `oldLines === 0`; an `'equal'` covers the same number of lines on both sides.
 */
export interface Edit {
  type: 'equal' | 'delete' | 'insert'
  /** First line of the run in the old text. */
  oldStart: number
  /** Lines of the old text in the run. */
  oldLines: number
  /** First line of the run in the new text. */
  newStart: number
  /** Lines of the new text in the run. */
  newLines: number
}

/** An edit with its lines, each including its line ending. */
export interface EditWithLines<Line> extends Edit {
  /** The old lines for a `'delete'`, the new lines otherwise. */
  lines: Line[]
}

export interface DiffOptions {
  /**
   * Whitespace to ignore when comparing lines. `'trailing'`: at the end of a
   * line. `'change'`: also the amount of whitespace elsewhere. `'all'`: all
   * whitespace. Default: `'none'`.
   */
  ignoreWhitespace?: 'none' | 'trailing' | 'change' | 'all'
  /** Ignore the case of ASCII letters. Default: `false`. */
  ignoreCase?: boolean
  /** Search for the shortest script. Can take quadratic time. Default: `false`. */
  minimal?: boolean
  /** Add the `lines` of every edit. Default: `false`. */
  lines?: boolean
}

export interface Stats {
  /** Lines added. */
  insertions: number
  /** Lines removed. */
  deletions: number
  /** Lines kept. */
  unchanged: number
}

export interface PatchOptions {
  /** Label of the `---` line. Default: `'a'`. */
  oldLabel?: string
  /** Label of the `+++` line. Default: `'b'`. */
  newLabel?: string
  /** Unchanged lines around each change. Default: `3`. */
  context?: number
}

export interface MergeOptions {
  /**
   * How a conflict is written. `'merge'`: both sides. `'diff3'`: both sides
   * and the base. `'zdiff3'`: like `'diff3'`, with the lines both sides agree
   * on moved out of the conflict. Default: `'merge'`.
   */
  style?: 'merge' | 'diff3' | 'zdiff3'
  /** Length of the conflict markers, 1 to 64. Default: `7`. */
  markerSize?: number
  /** Text after the `|||||||` marker. */
  baseLabel?: string
  /** Text after the `<<<<<<<` marker. */
  oursLabel?: string
  /** Text after the `>>>>>>>` marker. */
  theirsLabel?: string
  /** Line ending of the conflict markers. Default: `'auto'`, taken from the inputs. */
  eol?: 'auto' | '\n' | '\r\n'
}

export interface MergeResult<T> {
  /** The merged text, with conflict markers where both sides changed the same lines. */
  text: T
  /** Number of conflicts. `0` means a clean merge. */
  conflicts: number
}

/** The error thrown by `applyPatch`. */
export interface PatchError extends Error {
  code: 'ERR_DIFF_NOT_A_PATCH' | 'ERR_DIFF_BAD_HUNK' | 'ERR_DIFF_MISMATCH' | 'ERR_DIFF_MULTI_FILE'
  /** 1-based line of the patch where the problem is, when it has one. */
  line?: number
}

/** The line edits that turn `oldText` into `newText`, covering both in order. */
export declare function diffLines<A extends Input, B extends Input>(
  oldText: A, newText: B, options: DiffOptions & { lines: true }
): Array<EditWithLines<Output<A> | Output<B>>>
export declare function diffLines(oldText: Input, newText: Input, options?: DiffOptions): Edit[]

/** Counts the lines added, removed and kept. */
export declare function stats(oldText: Input, newText: Input): Stats

/** A unified patch from `oldText` to `newText`. Empty when they are identical. */
export declare function createPatch<A extends Input, B extends Input>(
  oldText: A, newText: B, options?: PatchOptions
): A extends string ? Output<B> : Buffer

/** Applies a single-file unified patch. Throws a `PatchError` when it does not apply exactly. */
export declare function applyPatch<T extends Input>(base: T, patch: Input): Output<T>

/** Merges the changes from `base` to `ours` and from `base` to `theirs`, line by line. */
export declare function merge3(base: string, ours: string, theirs: string, options?: MergeOptions): MergeResult<string>
export declare function merge3(base: Input, ours: Input, theirs: Input, options?: MergeOptions): MergeResult<string | Buffer>

/** Like `diffLines`, on a thread of the libuv pool. Errors reject the promise. */
export declare function diffLinesAsync<A extends Input, B extends Input>(
  oldText: A, newText: B, options: DiffOptions & { lines: true }
): Promise<Array<EditWithLines<Output<A> | Output<B>>>>
export declare function diffLinesAsync(oldText: Input, newText: Input, options?: DiffOptions): Promise<Edit[]>

/** Like `stats`, on a thread of the libuv pool. */
export declare function statsAsync(oldText: Input, newText: Input): Promise<Stats>

/** Like `createPatch`, on a thread of the libuv pool. */
export declare function createPatchAsync<A extends Input, B extends Input>(
  oldText: A, newText: B, options?: PatchOptions
): Promise<A extends string ? Output<B> : Buffer>

/** Like `applyPatch`, on a thread of the libuv pool. Rejects with a `PatchError` when the patch does not apply exactly. */
export declare function applyPatchAsync<T extends Input>(base: T, patch: Input): Promise<Output<T>>

/** Like `merge3`, on a thread of the libuv pool. */
export declare function merge3Async(base: string, ours: string, theirs: string, options?: MergeOptions): Promise<MergeResult<string>>
export declare function merge3Async(base: Input, ours: Input, theirs: Input, options?: MergeOptions): Promise<MergeResult<string | Buffer>>

/** Whether the data looks like a binary file rather than text. */
export declare function isBinary(data: Input): boolean

/** Keeps a base text to compare many revisions against it. */
export declare class Differ<T extends Input = Input> {
  constructor(base: T)
  /** The line edits that turn the base into `revision`. */
  diffLines<R extends Input>(
    revision: R, options: { minimal?: boolean, lines: true }
  ): Array<EditWithLines<Output<T> | Output<R>>>
  diffLines(revision: Input, options?: { minimal?: boolean, lines?: boolean }): Edit[]
}
