import { AgentDocument } from "@daive/plugin-agents/shared"
import { DraftSummary, Issue, Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import {
  DraftSkill,
  SkillDetail,
  SkillDraft,
  SkillDraftState,
  SkillFileContent,
  SkillIndexState,
  SkillPlace,
} from "./skill.ts"

/** What "Make it an agent" shows before it saves. */
export const SkillAgentPreview = Schema.Struct({
  agent: AgentDocument,
  issues: Schema.Array(Issue),
  /** What the skill runs without asking while it is active, as written. */
  unasked: Schema.Array(Schema.String),
  digest: Schema.String,
})
export type SkillAgentPreview = typeof SkillAgentPreview.Type

/** A skill, by its place and its folder under the place's skills folder. */
const SkillRef = { place: SkillPlace, folder: Schema.String }

/** What the pages of this plugin ask its server side. Both sides import this module. */
export class SkillsRpcs extends RpcGroup.make(
  /** Every skill found, at once and on each change (a file edited, a workspace added). */
  Rpc.make("WatchSkills", { success: SkillIndexState, stream: true }),
  /** "Refresh": reads every place again (some systems lose the events of a watch). */
  Rpc.make("RefreshSkills", { success: Schema.Void }),
  /** One skill in full, for its editor. Refused when there is none there. */
  Rpc.make("ListSkill", { payload: SkillRef, success: SkillDetail, error: Refused }),
  /**
   * The `SKILL.md` a save of `draft` writes, byte for byte: `original` is the file as read (its
   * comments, order and styles kept), `null` for a new skill. `hooksError` says why the hooks'
   * YAML is not a map of events, when it is not.
   */
  Rpc.make("PreviewSkill", {
    payload: { original: Schema.NullOr(Schema.String), draft: SkillDraft },
    success: Schema.Struct({ text: Schema.String, hooksError: Schema.NullOr(Schema.String) }),
  }),
  /**
   * Writes `draft` over the skill `previous` of `place`: another folder renames it. `base` is the
   * digest the editor read, refused when the file changed since. Refused when Claude Code would
   * refuse the skill, or it is read-only.
   */
  Rpc.make("SaveSkill", {
    payload: {
      place: SkillPlace,
      previous: Schema.String,
      draft: SkillDraft,
      base: Schema.String,
    },
    success: SkillDetail,
    error: Refused,
  }),
  /**
   * Deletes a skill, its folder with it (of a skill whose folder is a link, the link alone).
   * `base` is the digest of the `SKILL.md` I saw: refused when it changed since.
   */
  Rpc.make("DeleteSkill", {
    payload: { ...SkillRef, base: Schema.String },
    error: Refused,
  }),
  /** A supporting file of a skill, as the editor opens it. */
  Rpc.make("ListSkillFile", {
    payload: { ...SkillRef, path: Schema.String },
    success: SkillFileContent,
    error: Refused,
  }),
  /**
   * Writes a supporting file of a skill (not its `SKILL.md`): `base` is the digest read, `null`
   * for a new file, refused when it exists.
   */
  Rpc.make("SaveSkillFile", {
    payload: {
      ...SkillRef,
      path: Schema.String,
      text: Schema.String,
      base: Schema.NullOr(Schema.String),
    },
    success: Schema.Struct({ digest: Schema.String }),
    error: Refused,
  }),
  /** The template of "Create with Claude"'s first message: the setting `authorPrompt`. */
  Rpc.make("ListSkillAuthor", {
    success: Schema.Struct({ prompt: Schema.String }),
  }),
  /**
   * The agent "Make it an agent" would save for a skill, under a name no agent has, and what it
   * lacks to be one; `digest` is the `SKILL.md` it is made from. Refused as it would be.
   */
  Rpc.make("ListSkillAgent", { payload: SkillRef, success: SkillAgentPreview, error: Refused }),
  /**
   * "Make it an agent": saves the agent of a skill (a copy) and returns its name. `base` is the
   * digest of the preview I saw: refused when the skill changed since.
   * Refused when the skill cannot run with `/`, or with the problems of the agent it would make.
   */
  Rpc.make("CreateAgentFromSkill", {
    payload: { ...SkillRef, base: Schema.String },
    success: Schema.Struct({ name: Schema.String }),
    error: Refused,
  }),
  /** The drafts of new skills, at once and on each change. */
  Rpc.make("WatchSkillDrafts", { success: Schema.Array(DraftSummary), stream: true }),
  /**
   * Makes the draft `id` of a new skill for `place`, from the starting point `start` or empty; one
   * already there is given as it is. `draft` is what the editor holds as it makes it. With
   * `author` ("Create with Claude"), the draft starts with its `name` and `description`, and its
   * docked author is opened and sent the rendered `authorPrompt`.
   */
  Rpc.make("CreateSkillDraft", {
    payload: {
      id: Schema.String,
      place: SkillPlace,
      start: Schema.NullOr(Schema.String),
      draft: Schema.NullOr(SkillDraft),
      author: Schema.NullOr(Schema.Struct({ name: Schema.String, description: Schema.String })),
    },
    success: DraftSkill,
    error: Refused,
  }),
  /** A draft followed: its `SKILL.md` and files as Claude and the editor write them. */
  Rpc.make("WatchSkillDraft", {
    payload: { id: Schema.String },
    success: SkillDraftState,
    stream: true,
    error: Refused,
  }),
  /** The form's autosave: writes `SKILL.md` of the draft; refused when it changed since `base`. */
  Rpc.make("WriteSkillDraft", {
    payload: { id: Schema.String, draft: SkillDraft, base: Schema.NullOr(Schema.String) },
    success: Schema.Struct({ digest: Schema.String }),
    error: Refused,
  }),
  Rpc.make("DiscardSkillDraft", { payload: { id: Schema.String }, error: Refused }),
  /**
   * The first "Create the skill": writes `draft` in the draft, moves its folder to `place`'s skills folder
   * under its name, and its author follows. Refused as `SaveSkill` refuses, and while its author
   * is in the middle of a turn.
   */
  Rpc.make("PromoteSkillDraft", {
    payload: { id: Schema.String, place: SkillPlace, draft: SkillDraft },
    success: SkillDetail,
    error: Refused,
  }),
  /**
   * The editor's dock: the author of the draft `draft`, or of the skill `folder` of `place`, which
   * writes in that folder; taken up again while held, unless `fresh`.
   */
  Rpc.make("OpenSkillDock", {
    payload: {
      draft: Schema.NullOr(Schema.String),
      skill: Schema.NullOr(Schema.Struct(SkillRef)),
      title: Schema.optionalKey(Schema.String),
      fresh: Schema.optionalKey(Schema.Boolean),
    },
    success: Schema.Struct({ session: Schema.String }),
    error: Refused,
  }),
) {}
