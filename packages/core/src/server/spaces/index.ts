/**
 * The spaces context: the subjects I work on in the Focus mode. My spaces (`SpaceStore`), what
 * each holds now (`Spaces`: its targets, its runs, what happened) and its Buddy, the session that
 * runs it. Nothing in it knows a plugin: a kind of target says what its targets are gathered by
 * (`TargetKind.groups`) and keeps reading what the spaces follow (`TargetKind.follow`). A new space
 * is a draft (`SpaceDrafts`), which Claude may write with me (`SpaceAuthor`).
 */
import { Layer } from "effect"
import { SpaceAuthor } from "./application/SpaceAuthor.ts"
import { SpaceDrafts } from "./application/SpaceDrafts.ts"
import { Spaces } from "./application/Spaces.ts"

export { readMembers } from "./application/readMembers.ts"
export { SpaceAuthor } from "./application/SpaceAuthor.ts"
export { SpaceDrafts } from "./application/SpaceDrafts.ts"
export { SpaceStore } from "./application/SpaceStore.ts"
export { Spaces } from "./application/Spaces.ts"
export { isBuddy } from "./domain/buddy.ts"
export { SPACES_FILE_NAME, startedSince } from "./domain/spacesFile.ts"
export { SpaceHandlers } from "./rpc/handlers.ts"

/** What each space holds now, and its Buddy. Needs `SpaceStore`, the catalog, the runs and the sessions. */
export const SpacesLive = Spaces.layer

/** The drafts of new spaces and their author. Needs `Spaces` and the SDK's `Sessions`, given by the app. */
export const SpaceEditingLive = SpaceAuthor.layer.pipe(Layer.provideMerge(SpaceDrafts.layer))
