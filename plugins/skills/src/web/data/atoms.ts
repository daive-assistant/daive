import {
  type NavBadge,
  type PluginClient,
  pluginClient,
  sessionSlashCommandsAtom,
  watchAtom,
} from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import type { RpcGroup } from "effect/rpc"
import { SkillsMessages } from "../../messages.ts"
import { SkillsPlugin } from "../../shared/plugin.ts"
import type { SkillsRpcs } from "../../shared/rpcs.ts"
import type { SkillIndexState, SkillPlace } from "../../shared/skill.ts"
import { completionsOf } from "../model/completions.ts"

/** The plugin's id: its pages are under `/p/skills`. */
export const PLUGIN_ID = "skills"

/**
 * The client of this plugin's RPCs, on its own WebSocket. Its type is written: inferred, so many
 * RPCs are more than a declaration file holds.
 */
export const SkillsClient: PluginClient<RpcGroup.Rpcs<typeof SkillsRpcs>> =
  pluginClient(SkillsPlugin)

/** Every skill found, followed live; subscribed again when the connection comes back. */
export const skillsAtom = watchAtom(SkillsClient, "WatchSkills", undefined).pipe(Atom.keepAlive)

/** The index once read, `null` before. */
export const skillsValueAtom = Atom.make((get): SkillIndexState | null => {
  const result = get(skillsAtom)
  return AsyncResult.isSuccess(result) ? result.value : null
})

export const refreshSkillsAtom = SkillsClient.mutation("RefreshSkills")

/** The sidebar's count: every skill found; a mark instead while they cannot be read. */
export const skillsBadgeAtom = Atom.make((get): NavBadge | null => {
  const result = get(skillsAtom)
  if (AsyncResult.isSuccess(result)) {
    return { count: result.value.skills.length, tone: "neutral" }
  }
  return AsyncResult.isFailure(result)
    ? { count: 0, tone: "neutral", unreadable: SkillsMessages.text("list.errorTitle") }
    : null
})

/** The key of a skill for `skillDetailAtom`. */
export const detailKey = (place: SkillPlace, folder: string): string =>
  JSON.stringify({ place, folder })

/** One skill in full, read now; refreshed after a save and when its file changes. */
export const skillDetailAtom = Atom.family((key: string) => {
  const { place, folder } = JSON.parse(key) as { place: SkillPlace; folder: string }
  return SkillsClient.query("ListSkill", { place, folder })
})

export const previewSkillAtom = SkillsClient.mutation("PreviewSkill")
export const saveSkillAtom = SkillsClient.mutation("SaveSkill")
export const deleteSkillAtom = SkillsClient.mutation("DeleteSkill")
export const readSkillFileAtom = SkillsClient.mutation("ListSkillFile")
export const saveSkillFileAtom = SkillsClient.mutation("SaveSkillFile")

/** The template of "Create with Claude"'s first message, read when the dialog opens. */
export const authorPromptAtom = SkillsClient.query("ListSkillAuthor", undefined)

/** The agent "Make it an agent" would save, read as its dialog opens. */
export const skillAgentAtom = Atom.family((key: string) => {
  const { place, folder } = JSON.parse(key) as { place: SkillPlace; folder: string }
  return SkillsClient.query("ListSkillAgent", { place, folder })
})

/** "Make it an agent": saves the agent of a skill, returns its name. */
export const createAgentAtom = SkillsClient.mutation("CreateAgentFromSkill")

/**
 * The `/` list of a session of `workspace` (empty: none), from the index; keyed by
 * `<session>|<workspace>`.
 */
export const sessionCompletionsAtom = Atom.family((key: string) => {
  const session = key.slice(0, key.indexOf("|"))
  const workspace = key.slice(key.indexOf("|") + 1)
  return Atom.make((get) => {
    // What Claude Code reported for the session, once a process of it told.
    const told = get(sessionSlashCommandsAtom(session))
    const reported = AsyncResult.isSuccess(told) ? told.value : null
    return AsyncResult.map(get(skillsAtom), (state) =>
      completionsOf(state.skills, workspace === "" ? null : workspace, reported),
    )
  })
})

/** The drafts of new skills, followed live. */
export const skillDraftsAtom = watchAtom(SkillsClient, "WatchSkillDrafts", undefined).pipe(
  Atom.keepAlive,
)

/** One draft, as Claude and the editor write it; `Gone` once saved or thrown away. */
export const skillDraftAtom = Atom.family((id: string) =>
  watchAtom(SkillsClient, "WatchSkillDraft", { id }),
)

export const createSkillDraftAtom = SkillsClient.mutation("CreateSkillDraft")
export const writeSkillDraftAtom = SkillsClient.mutation("WriteSkillDraft")
export const discardSkillDraftAtom = SkillsClient.mutation("DiscardSkillDraft")
export const promoteSkillDraftAtom = SkillsClient.mutation("PromoteSkillDraft")
export const openSkillDockAtom = SkillsClient.mutation("OpenSkillDock")
