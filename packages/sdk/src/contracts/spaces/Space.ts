import { Schema } from "effect"
import { Subject } from "../actions/Action.ts"
import { CORE_SOURCE } from "../notifications/Notification.ts"
import { RunSummary } from "../runs/Run.ts"
import type { SessionOrigin } from "../sessions/Session.ts"
import { LinkCertainty } from "../targets/Link.ts"
import { TargetRef, TargetSummary, targetKey } from "../targets/Target.ts"
import { Text } from "../values/Text.ts"
import { LabelledRef } from "../values/Value.ts"
import { WorkspaceId } from "../workspaces/Workspace.ts"

/**
 * A space: one subject I work on, in the Focus mode, with everything about it in one place. It
 * follows targets (a whole group of a kind, a Linear project, or one of them), and shows them with
 * what is linked to them, the runs that work on them and Buddy, its own session. It is mine, kept
 * in the home of this machine, never in git.
 */

export const SPACE_LIMITS = {
  /** Characters of its name. */
  name: 60,
  /** Characters of what it is about, which Buddy reads. */
  note: 2_000,
  /** What one space follows at most. */
  follows: 20,
  /** The spaces kept. */
  spaces: 50,
  /** Targets a space shows at most: past them, it says how many it leaves out. */
  targets: 500,
  /** Ended runs a space shows, besides those under way. */
  endedRuns: 30,
  /** What happened, as its live list shows it. */
  news: 100,
  /** The runs Buddy may start alone in a day, at most. */
  alonePerDay: 50,
  /** Targets the preview of a space shows: past them, it says how many there are. */
  previewed: 100,
  /** Characters of the first message Buddy gets when I make a space. */
  message: 4_000,
} as const

/** What Buddy may start alone in a day, until I say otherwise. */
export const ALONE_PER_DAY = 10

/**
 * What a space follows: a group of a kind of target as its plugin offers it (`TargetGroups`), a
 * view of a kind (`ViewInfo`), or one target. A view brings what it lists now, as it changes; one
 * that is gone brings nothing, and the space says so. A group followed `linked` shows only its targets linked to what the space follows
 * whole: a repository beside a project, so that the merge requests of the project's issues show
 * and the others do not.
 */
export const SpaceFollow = Schema.TaggedUnion({
  Group: {
    /** The kind's whole name. */
    kind: Schema.String,
    group: Schema.String,
    /** As it was named when I added it. */
    label: Schema.String,
    only: Schema.Literals(["all", "linked"]),
  },
  View: {
    /** The kind's whole name. */
    kind: Schema.String,
    /** `ViewInfo.id`: it stays when the view is renamed. */
    view: Schema.String,
    /** As it was named when I added it. */
    label: Schema.String,
  },
  Target: { ref: TargetRef, label: Schema.String },
})
export type SpaceFollow = typeof SpaceFollow.Type

/** What names one follow of a space: two of the same are one. */
export const followKey = (follow: SpaceFollow): string => {
  switch (follow._tag) {
    case "Group":
      return `group:${follow.kind}:${follow.group}`
    case "View":
      return `view:${follow.kind}:${follow.view}`
    case "Target":
      return `target:${targetKey(follow.ref)}`
  }
}

/**
 * My yes to Buddy starting an action alone in a space: it holds for the action as I saw it
 * (`digest`); once it changed, Buddy asks again.
 */
export const SpaceAlone = Schema.Struct({
  subject: Subject,
  digest: Schema.String,
  at: Schema.Number,
})
export type SpaceAlone = typeof SpaceAlone.Type

export const Space = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** What it is about, in my words. */
  note: Schema.String,
  follows: Schema.Array(SpaceFollow),
  /** Buddy's session, `null` before I opened it. */
  buddy: Schema.NullOr(Schema.String),
  /** What happens in the space opens a turn of Buddy; otherwise it reads it with my next message. */
  awake: Schema.Boolean,
  alone: Schema.Array(SpaceAlone),
  /** The runs Buddy may start alone in 24 hours. */
  alonePerDay: Schema.Int,
  /** Put aside: its tab leaves the bar, and it follows nothing. */
  parked: Schema.Boolean,
  createdAt: Schema.Number,
})
export type Space = typeof Space.Type

/** A target of a space. */
export const SpaceTarget = Schema.Struct({
  target: TargetSummary,
  /** The space follows it itself; otherwise it is here for what it is linked to. */
  followed: Schema.Boolean,
  /** The followed targets it is linked to, by key; a guess is said as one. */
  linkedTo: Schema.Array(Schema.Struct({ key: Schema.String, certainty: LinkCertainty })),
})
export type SpaceTarget = typeof SpaceTarget.Type

/** One thing that happened in a space. */
export const SpaceNews = Schema.Struct({
  /** The event's id. */
  id: Schema.String,
  at: Schema.Number,
  /** The event's whole name. */
  name: Schema.String,
  /** What its kind says it is. */
  label: Text,
  /** What it happened to, as named now, with its page. */
  target: Schema.NullOr(
    Schema.Struct({ ref: LabelledRef, title: Schema.String, href: Schema.NullOr(Schema.String) }),
  ),
  run: Schema.NullOr(Schema.Struct({ id: Schema.String, label: Text })),
  /** The stage it moved to, by the id its kind gives it (`core.space.moved`). */
  stage: Schema.NullOr(Schema.String),
})
export type SpaceNews = typeof SpaceNews.Type

/** A space in the bar of the Focus mode. */
export const SpaceSummary = Schema.Struct({
  space: Space,
  /** Its targets, counted. */
  targets: Schema.Int,
  /** Its runs not ended, and those ended that still wait for me. */
  runs: Schema.Array(Schema.String),
  /** The sessions of those runs. */
  sessions: Schema.Array(Schema.String),
})
export type SpaceSummary = typeof SpaceSummary.Type

/** What one thing a space follows brings now. */
export const FollowState = Schema.Struct({
  key: Schema.String,
  /** The targets it brings by itself. */
  targets: Schema.Int,
  /** Its kind no longer offers this view: it brings nothing until I take it off. */
  gone: Schema.Boolean,
})
export type FollowState = typeof FollowState.Type

/** Everything a space shows. */
export const SpaceView = Schema.Struct({
  /** What each thing it follows brings, in its order. */
  follows: Schema.Array(FollowState),
  /** The workspaces its targets and its runs are in, the one with most of them first. */
  workspaces: Schema.Array(WorkspaceId),
  targets: Schema.Array(SpaceTarget),
  /** How many targets it has: more than `targets` holds past `SPACE_LIMITS.targets`. */
  total: Schema.Int,
  /** Its runs, no step of another: those under way first, then the last ended. */
  runs: Schema.Array(RunSummary),
  /** What happened, the newest first. */
  news: Schema.Array(SpaceNews),
})
export type SpaceView = typeof SpaceView.Type

/** What I write of a space. */
export const SpaceDraft = Schema.Struct({
  name: Schema.String,
  note: Schema.String,
  follows: Schema.Array(SpaceFollow),
})
export type SpaceDraft = typeof SpaceDraft.Type

/** A group worth following beside the rest: it holds targets of a workspace the space touches. */
export const SuggestedGroup = Schema.Struct({
  kind: Schema.String,
  group: Schema.String,
  label: Schema.String,
})
export type SuggestedGroup = typeof SuggestedGroup.Type

/** What a space would hold, before I make it: read as its plugins would for a space, live. */
export const SpacePreview = Schema.Struct({
  follows: Schema.Array(FollowState),
  /** The first of them (`SPACE_LIMITS.previewed`). */
  targets: Schema.Array(SpaceTarget),
  total: Schema.Int,
  workspaces: Schema.Array(WorkspaceId),
  suggested: Schema.Array(SuggestedGroup),
})
export type SpacePreview = typeof SpacePreview.Type

/** An action Buddy may start alone, as I saw it (`digest`). */
export const AloneAsked = Schema.Struct({ subject: Subject, digest: Schema.String })
export type AloneAsked = typeof AloneAsked.Type

/** What `SessionOrigin.kind` says of Buddy's session: its label is the space's id. */
export const SPACE_SESSION_KIND = "space"

/**
 * Whether `session` is a Buddy, the one of its space now or one I replaced: the core alone opens
 * one. It launches the work, any of my actions included those that work as subagents elsewhere,
 * and edits nothing itself.
 */
export const isBuddy = (session: { readonly origin?: SessionOrigin | null }): boolean =>
  session.origin?.plugin === CORE_SOURCE && session.origin.kind === SPACE_SESSION_KIND

/** The page of the space `id`. */
export const spaceRoute = (id: string): string => `/focus/${encodeURIComponent(id)}`
