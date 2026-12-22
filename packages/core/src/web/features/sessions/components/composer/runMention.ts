import {
  type LabelledRef,
  type Session,
  type Subject,
  subjectKey,
  type Text,
  worksAsSubagentOf,
  worksIn,
} from "@daive/sdk/contracts"
import { rankOptions } from "@daive/sdk/ui"
import {
  type ActionLook,
  type Contributed,
  catalogAtom,
  type MentionItem,
  type MentionProvider,
  navigate,
  sessionAtom,
  workspacesAtom,
} from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { Play, Plus } from "lucide-react"
import { CatalogWebMessages, kindLabelOf } from "../../../catalog/index.ts"
import { runsAtom, sessionTargetsAtom } from "../../../runs/index.ts"
import {
  createKey,
  isCreateKey,
  type MyLaunch,
  noActionYet,
  RUN_PREFIX,
  runChoicesOf,
  sessionTargetsOf,
  usesOf,
} from "../../model/runMentionModel.ts"

/** A row of a `@` shortcut of the core: one it shows without inserting it (`⊘`) is `disabled`. */
export interface CoreMentionItem extends MentionItem {
  readonly disabled?: boolean
}

/** Whether `item` is shown and not taken. */
export const isDisabledItem = (item: MentionItem): boolean =>
  "disabled" in item && (item as CoreMentionItem).disabled === true

/** A `@` shortcut of the core: it may say something above its rows (`notice`). */
export interface CoreMentionProvider extends MentionProvider {
  /** Said above the rows once they are read: why there are none, or what the rows are. */
  readonly notice?: (query: string, items: ReadonlyArray<MentionItem>) => Text | null
  /** Its title above the rows, from the session and the labels of what it works on. */
  readonly heading?: (context: {
    readonly session: Session
    readonly worksOn: ReadonlyArray<string>
  }) => Text
  /** Said under the rows, once there are some. */
  readonly hint?: Text
  /** Said when its rows could not be read. */
  readonly failed?: Text
  /** Its rows are read from the server: lines of a skeleton stand for them meanwhile. */
  readonly skeleton?: boolean
}

/**
 * What I launch from the composer of the session `id`, while the tab lives: the card above the
 * composer, then the runs it launched, until I close it.
 */
export const myLaunchAtom = Atom.family((_session: string) =>
  Atom.make<MyLaunch | null>(null).pipe(Atom.keepAlive),
)

const NO_ITEMS: ReadonlyArray<MentionItem> = []

/**
 * The core's `@run-` shortcut in the composer of the session `session`: the actions that run apart
 * from the conversation (`runChoicesOf`: those on what the session works on first, then the most
 * used), each with its kind, its name and the target it would take, or its problems. Choosing one
 * leaves the message and opens my card on it (`onPick`). With no action of mine yet, a row per
 * kind that knows where a new one is written (`ActionLook.create`). Never an unlisted action, nor
 * one of a kind whose actions work as subagents (`ActionKindInfo.subagents`): those are `@agent-`.
 */
export const runMentionOf = ({
  session,
  text,
  looks,
  onPick,
}: {
  readonly session: string
  readonly text: (text: Text) => string
  /** Read when the list is computed: the looks of the kinds, as the plugins give them now. */
  readonly looks: () => ReadonlyMap<string, Contributed<ActionLook>>
  readonly onPick: (launch: {
    readonly subject: Subject
    readonly targets: ReadonlyArray<LabelledRef>
  }) => void
}): CoreMentionProvider => ({
  id: "core.runs",
  prefix: RUN_PREFIX,
  label: CatalogWebMessages.text("draft.mention"),
  icon: Play,
  search: Atom.family((query: string) =>
    Atom.make((get): AsyncResult.AsyncResult<ReadonlyArray<MentionItem>, unknown> => {
      const catalog = get(catalogAtom)
      if (!AsyncResult.isSuccess(catalog)) return AsyncResult.map(catalog, () => NO_ITEMS)
      const held = get(sessionAtom(session))
      const worksOn = get(sessionTargetsAtom(session))
      if (held === undefined || AsyncResult.isInitial(worksOn)) {
        return AsyncResult.initial<ReadonlyArray<MentionItem>, unknown>(true)
      }
      const workspaces = get(workspacesAtom)
      const runs = get(runsAtom)
      const known = AsyncResult.isSuccess(workspaces) ? workspaces.value : []
      const targets =
        held === null
          ? []
          : sessionTargetsOf(
              held,
              AsyncResult.isSuccess(worksOn)
                ? worksOn.value
                    .filter((one) => one.certainty !== "guessed")
                    .map((one) => one.target)
                : [],
              (id) => known.find((one) => one.id === id)?.name ?? id,
            )
      const { actionKinds } = catalog.value
      // From a session, an agent works in its conversation (`@agent-`), never apart.
      const launchables = catalog.value.launchables.filter(
        (one) =>
          !worksAsSubagentOf(actionKinds, one.subject.kind) &&
          worksIn(one, held?.workspace ?? null, known),
      )
      const looked = looks()
      // What I typed ranks them again: by label, then by name and description.
      const choices = rankOptions(
        runChoicesOf(
          launchables,
          targets,
          usesOf(AsyncResult.isSuccess(runs) ? runs.value : []),
        ).map((choice) => ({
          choice,
          label: text(choice.launchable.label),
          keywords: [choice.launchable.subject.name, text(choice.launchable.description)],
        })),
        query,
      ).map(({ option }) => option.choice)
      const items = choices.map(({ launchable, on }): MentionItem => {
        const { subject } = launchable
        const where =
          launchable.issues.length > 0
            ? text(CatalogWebMessages.text("draft.problems"))
            : on === null
              ? null
              : text(CatalogWebMessages.text("draft.on", { target: on.label }))
        const icon = looked.get(subject.kind)?.value.icon
        return {
          key: subjectKey(subject),
          title: launchable.label,
          meta: [text(kindLabelOf(catalog.value, subject)), subject.name, where]
            .filter((one) => one !== null)
            .join(" · "),
          ...(icon === undefined ? {} : { icon }),
          insert: "",
          run: () => onPick({ subject, targets: on === null ? [] : [on] }),
        }
      })
      if (!noActionYet(launchables)) return AsyncResult.success(items)
      // Nothing of mine yet: where each listed kind writes a new one.
      const create = actionKinds.flatMap(({ kind, subagents }): ReadonlyArray<MentionItem> => {
        const made = looked.get(kind)?.value.create
        return made === undefined || subagents === true
          ? []
          : [
              {
                key: createKey(kind),
                title: made.label,
                icon: Plus,
                run: () => navigate(made.path),
              },
            ]
      })
      return AsyncResult.success([...items, ...create])
    }),
  ),
  notice: (query, items) =>
    items.some((item) => isCreateKey(item.key)) || (items.length === 0 && query.trim() === "")
      ? CatalogWebMessages.text("draft.none")
      : items.length === 0
        ? CatalogWebMessages.text("draft.noMatch", { query: query.trim() })
        : null,
})
