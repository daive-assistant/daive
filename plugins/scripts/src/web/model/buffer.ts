import type { ScriptSource } from "../../shared/rpcs.ts"
import { type Draft, draftOf, sameDraft } from "./draft.ts"

/**
 * The editor's buffer and the folder it follows: what is on disk (Claude's, an editor's, the
 * page's own writes), what my buffer started from, and a version of the disk that differs from
 * both while I have changes of mine: a conflict for me to settle. Pure.
 */

/** The script as last read: its draft and its digest (what a save's `base` is). */
export interface Disk {
  readonly digest: string
  readonly draft: Draft
}

/** The script `source` as a `Disk`. */
export const diskOf = (source: ScriptSource): Disk => ({
  digest: source.digest,
  draft: draftOf(source),
})

/** The editor's buffer against the folder. */
export interface BufferState {
  /** The folder as last read. */
  readonly disk: Disk
  /** The version my buffer started from: its digest is what a save is guarded by. */
  readonly base: Disk
  /** What I am writing. */
  readonly buffer: Draft
  /** A version of the folder written by someone else while I had changes: theirs or mine? */
  readonly conflict: Disk | null
}

export const initialBuffer = (disk: Disk): BufferState => ({
  disk,
  base: disk,
  buffer: disk.draft,
  conflict: null,
})

/** Whether my buffer holds changes its base does not. */
export const isDirty = (state: BufferState): boolean => !sameDraft(state.buffer, state.base.draft)

export type BufferEvent =
  /** The folder as it is now. */
  | { readonly _tag: "Disk"; readonly disk: Disk }
  /** I changed the buffer. */
  | { readonly _tag: "Edit"; readonly update: (draft: Draft) => Draft }
  /** The editor wrote `draft` to the folder (a save): the folder's digest now. */
  | { readonly _tag: "Wrote"; readonly digest: string; readonly draft: Draft }
  /** "Take theirs": their version replaces my buffer. */
  | { readonly _tag: "TakeTheirs" }
  /** "Keep mine": my buffer, over their version (the next write replaces it). */
  | { readonly _tag: "KeepMine" }
  /** "Discard my changes". */
  | { readonly _tag: "Discard" }

/** The buffer after `event`. */
export const reduceBuffer = (state: BufferState, event: BufferEvent): BufferState => {
  switch (event._tag) {
    case "Disk": {
      const disk = event.disk
      if (disk.digest === state.base.digest) {
        return { ...state, disk, conflict: null }
      }
      // Nothing of mine to lose: the buffer follows the folder.
      if (!isDirty(state)) {
        return { disk, base: disk, buffer: disk.draft, conflict: null }
      }
      // They wrote what I hold (my own write seen back, or the same change): no conflict.
      if (sameDraft(disk.draft, state.buffer)) {
        return { ...state, disk, base: disk, conflict: null }
      }
      return { ...state, disk, conflict: disk }
    }
    case "Edit":
      return { ...state, buffer: event.update(state.buffer) }
    case "Wrote": {
      const base: Disk = { digest: event.digest, draft: event.draft }
      // My own write, seen on disk before its answer came back, is no conflict.
      const conflict = state.conflict?.digest === event.digest ? null : state.conflict
      return {
        ...state,
        base,
        conflict,
        disk: state.disk.digest === event.digest ? state.disk : base,
      }
    }
    case "TakeTheirs":
      return state.conflict === null
        ? state
        : { ...state, base: state.conflict, buffer: state.conflict.draft, conflict: null }
    case "KeepMine":
      return state.conflict === null ? state : { ...state, base: state.conflict, conflict: null }
    case "Discard":
      return { ...state, buffer: state.base.draft, conflict: null }
  }
}
