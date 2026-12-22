import { launchableIn, type Subject, type Text } from "@daive/sdk/contracts"
import { rankOptions } from "@daive/sdk/ui"
import {
  type ActionLook,
  type Contributed,
  catalogValueAtom,
  type MentionItem,
  subjectLookOf,
} from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { Ban, Bot } from "lucide-react"
import { sessionSubagentsAtom } from "../../data/sessions.ts"
import { SessionsWebMessages } from "../../messages.ts"
import {
  SUBAGENT_PREFIX,
  subagentInsertOf,
  subagentsOnOf,
} from "../../model/subagentMentionModel.ts"
import type { CoreMentionItem, CoreMentionProvider } from "./runMention.ts"

const NO_ITEMS: ReadonlyArray<CoreMentionItem> = []

/**
 * The core's `@agent-` shortcut in the composer of the session `session`: my actions it is offered
 * as subagents (`ListSessionSubagents`, read again each time the list opens). Choosing one puts
 * `@agent-<key> ` in place of what I typed, and the rest of my message stays: the message I then
 * send starts it once without a card (`SendToSession`). One Claude Code shadows is shown, `⊘` and
 * why, and is not inserted.
 */
export const subagentMentionOf = ({
  session,
  text,
  looks,
}: {
  readonly session: string
  readonly text: (text: Text) => string
  /** Read when the list is computed: the looks of the kinds, as the plugins give them now. */
  readonly looks: () => ReadonlyMap<string, Contributed<ActionLook>>
}): CoreMentionProvider => ({
  id: "core.subagents",
  prefix: SUBAGENT_PREFIX,
  label: SessionsWebMessages.text("mention.label"),
  icon: Bot,
  search: Atom.family((query: string) =>
    Atom.make((get): AsyncResult.AsyncResult<ReadonlyArray<MentionItem>, unknown> => {
      const offered = get(sessionSubagentsAtom(session))
      if (!AsyncResult.isSuccess(offered)) return AsyncResult.map(offered, () => NO_ITEMS)
      const catalog = get(catalogValueAtom)
      const iconOf = (subject: Subject) =>
        subjectLookOf(looks(), (catalog && launchableIn(catalog, subject)) ?? { subject }).icon
      const ranked = rankOptions(
        offered.value.map((info) => ({
          info,
          label: text(info.label),
          keywords: [info.key, text(info.description)],
        })),
        query,
      )
      return AsyncResult.success(
        ranked.map(
          ({ option: { info, label } }): CoreMentionItem =>
            info.shadowed
              ? {
                  key: info.key,
                  title: label,
                  meta: SessionsWebMessages.text("mention.shadowed"),
                  icon: Ban,
                  disabled: true,
                }
              : {
                  key: info.key,
                  title: label,
                  meta: info.description,
                  icon: iconOf(info.subject),
                  insert: subagentInsertOf(info.key),
                },
        ),
      )
    }),
  ),
  heading: ({ session: held, worksOn }) => {
    const on = subagentsOnOf(held, worksOn)
    return SessionsWebMessages.text("mention.subagents", {
      target:
        on._tag === "Target"
          ? on.label
          : text(
              SessionsWebMessages.text(
                on._tag === "Worktree" ? "mention.thisWorktree" : "mention.thisWorkspace",
              ),
            ),
    })
  },
  hint: SessionsWebMessages.text("mention.hint"),
  failed: SessionsWebMessages.text("mention.failed"),
  skeleton: true,
  notice: (query, items) =>
    items.length === 0 && query.trim() === "" ? SessionsWebMessages.text("mention.none") : null,
})
