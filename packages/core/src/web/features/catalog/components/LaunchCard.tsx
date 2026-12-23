import {
  bindingFor,
  type CatalogSnapshot,
  hereOf,
  type LabelledRef,
  type Launchable,
  type LaunchDraft,
  type LaunchPlan,
  LaunchRefused,
  type LaunchRequest,
  literal,
  type MenuContext,
  type Need,
  type PermissionRequest,
  type PlannedPlacement,
  plan as planLaunch,
  type Session,
  type Subject,
  subjectKey,
  type TargetLookup,
  type TargetSnapshot,
  type Text,
  WORKSPACE_KIND,
  workspacesFor,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, Checkbox, DaiveLoader, Input, Select, SkeletonText, Textarea } from "@daive/sdk/ui"
import { failureTextOf, hrefOf, sessionAtom } from "@daive/sdk/web"
import { useAtom, useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Ban, CircleDashed, Hourglass, Play, RotateCcw, TriangleAlert, Zap } from "lucide-react"
import {
  type Dispatch,
  type KeyboardEvent,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { runRoute, runsAtom } from "../../runs/index.ts"
import { noWorkspaceGitAtom, workspaceGitAtom } from "../../workspaces/index.ts"
import {
  answerLaunchAtom,
  launchAtom,
  launchDraftAtom,
  parsedTargetsAtom,
  refsKey,
  targetsAtom,
} from "../data/catalog.ts"
import { useMenuContext, useTargets } from "../data/useCatalog.ts"
import { CatalogWebMessages } from "../messages.ts"
import {
  type DraftEdits,
  draftChanged,
  editsOf,
  heldTargetsOf,
  inputChanged,
  keptTargets,
  refKey,
  resetInput,
  swapTarget,
  toggleTarget,
  uncommittedOf,
} from "../model/draftModel.ts"
import {
  actionableNeeds,
  checkoutText,
  chooseInto,
  kindLabelOf,
  needTexts,
  readinessOf,
  typedInputsOf,
  valuesOf,
  workspaceName,
} from "../model/launchModel.ts"
import {
  LaunchForm,
  launchFieldsOf,
  type Reads,
  useLaunchReads,
  WorkspaceNeedSelect,
} from "./LaunchForm.tsx"
import { TargetChip } from "./TargetChip.tsx"

/**
 * Where a plan runs: this session's folder, or the one of the workspace `away` when the session is
 * not in it, as Buddy is in none (with how many files are uncommitted there, when git says), its
 * own worktree, or the checkout it names.
 */
const placementText = (
  placement: PlannedPlacement | null | undefined,
  uncommitted: number | null,
  away: string | null,
): Text | null => {
  const checkout = placement?.checkout
  if (checkout === undefined) return null
  if (checkout === null) return CatalogWebMessages.text("draft.nowhere")
  switch (checkout._tag) {
    case "Main":
    case "Existing":
      if (away !== null) {
        return uncommitted !== null && uncommitted > 0
          ? CatalogWebMessages.text("draft.awayFiles", { workspace: away, count: uncommitted })
          : CatalogWebMessages.text("draft.away", { workspace: away })
      }
      return uncommitted !== null && uncommitted > 0
        ? CatalogWebMessages.text("draft.hereFiles", { count: uncommitted })
        : CatalogWebMessages.text("draft.here")
    case "Isolated":
      return CatalogWebMessages.text("draft.apart", { base: checkout.base ?? checkout.branch })
    case "Branch":
      return checkoutText(checkout)
  }
}

/** How many files are uncommitted in the folder `placement` runs in, as git last read it. */
const useUncommitted = (placement: PlannedPlacement | null | undefined): number | null => {
  const workspace = placement?.workspace ?? null
  const git = useAtomValue(workspace === null ? noWorkspaceGitAtom : workspaceGitAtom(workspace))
  return uncommittedOf(placement, AsyncResult.isSuccess(git) ? git.value : null)
}

/** The run under way that holds each target of an `exclusive` action, by `refKey`. */
const useHeldTargets = (
  launchable: Launchable,
  targets: ReadonlyArray<LabelledRef>,
): ReadonlyMap<string, string> => {
  const runs = useAtomValue(runsAtom)
  return useMemo(
    () => heldTargetsOf(launchable, targets, AsyncResult.isSuccess(runs) ? runs.value : []),
    [launchable, targets, runs],
  )
}

/**
 * Why my answer failed: the launch's own refusal, else the server's words, else no answer; and
 * whether what the card showed is stale (to read again).
 */
const failureOf = (
  exit: Exit.Exit<unknown, unknown>,
): { readonly text: Text; readonly stale: boolean } | null => {
  if (Exit.isSuccess(exit)) return null
  const error = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
  if (error instanceof LaunchRefused) {
    const changed = error.needs.some((need) => need._tag === "Changed")
    const gone = error.needs.some((need) => need._tag === "TargetGone")
    return {
      text: changed ? CatalogWebMessages.text("draft.stale") : error.message,
      stale: changed || gone,
    }
  }
  return {
    text: failureTextOf(exit) ?? CatalogWebMessages.text("draft.noAnswer"),
    stale: false,
  }
}

/** The key of a card in `launchDraftAtom`: its session and its id. */
const cardKey = (session: string, card: string) => `${session}\u0000${card}`

/** The field an element of the card describes itself by, when I changed it (`data-draft-field`). */
const changedFieldOf = (element: EventTarget): string | null => {
  if (!(element instanceof HTMLElement)) return null
  for (const id of element.getAttribute("aria-describedby")?.split(" ") ?? []) {
    const mark = document.getElementById(id)?.querySelector<HTMLElement>("[data-draft-field]")
    const name = mark?.dataset.draftField
    if (name !== undefined) return name
  }
  return null
}

const Note = ({
  children,
  icon: Icon,
}: {
  readonly children: ReactNode
  readonly icon: typeof Zap
}) => (
  <p className="flex items-start gap-2 rounded-lg bg-waiting-soft px-2.5 py-2 text-waiting">
    <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
    <span>{children}</span>
  </p>
)

/** Under a field I changed: a dot, that Claude will know, and the way back to its value. */
const ChangedLine = ({
  name,
  onReset,
}: {
  readonly name: string
  readonly onReset: () => void
}) => {
  const t = useT(CatalogWebMessages)
  return (
    <span data-draft-field={name} className="inline-flex flex-wrap items-center gap-x-2">
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-waiting-dot" />
      <span>{t("draft.changed")}</span>
      <Button size="sm" variant="link" icon={RotateCcw} shortcut="Alt+Backspace" onClick={onReset}>
        {t("draft.reset")}
      </Button>
    </span>
  )
}

/** What a typed reference names, among the kinds the action works on: each one I may pick. */
const FoundTargets = ({
  query,
  launchable,
  onPick,
}: {
  readonly query: string
  readonly launchable: Launchable
  readonly onPick: (target: LabelledRef) => void
}) => {
  const t = useT(CatalogWebMessages)
  const read = useAtomValue(parsedTargetsAtom(query))
  if (AsyncResult.isInitial(read)) {
    return (
      <p className="flex items-center gap-1.5 text-tertiary">
        <DaiveLoader aria-hidden className="size-3.5 animate-rock" />
        {t("draft.reading", { target: query })}
      </p>
    )
  }
  const found = AsyncResult.isSuccess(read)
    ? read.value.filter((one) => bindingFor(launchable, one.ref.kind) !== undefined)
    : []
  if (found.length === 0) return <p className="text-waiting">{t("draft.noTarget", { query })}</p>
  return (
    <ul className="flex flex-col gap-0.5">
      {found.map((one) => (
        <li key={refKey(one.ref)}>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onPick({ kind: one.ref.kind, id: one.ref.id, label: one.label })}
          >
            <span className="font-mono text-mono-sm">{one.label}</span>
            {one.title === "" || one.title === one.label ? null : (
              <span className="truncate text-secondary">{one.title}</span>
            )}
          </Button>
        </li>
      ))}
    </ul>
  )
}

/** Another target in place of one: typed by its reference or URL, then picked. */
const TargetSwap = ({
  launchable,
  onPick,
  onClose,
}: {
  readonly launchable: Launchable
  readonly onPick: (target: LabelledRef) => void
  readonly onClose: () => void
}) => {
  const t = useT(CatalogWebMessages)
  const [typed, setTyped] = useState("")
  const [query, setQuery] = useState("")
  return (
    <div className="flex flex-col gap-1.5">
      <Input
        autoFocus
        size="sm"
        aria-label={t("draft.find")}
        placeholder={t("draft.find")}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !(event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            setQuery(typed.trim())
          } else if (event.key === "Escape") {
            event.stopPropagation()
            onClose()
          }
        }}
      />
      {query === "" ? null : <FoundTargets query={query} launchable={launchable} onPick={onPick} />}
    </div>
  )
}

/** One target of the draft: kept or not (a batch), read or not, and changed in place. */
const TargetRow = ({
  target,
  lookup,
  batch,
  kept,
  busy,
  heldBy,
  launchable,
  onToggle,
  onSwap,
  onRetry,
}: {
  readonly target: LabelledRef
  /** `undefined` while it is read. */
  readonly lookup: TargetLookup | undefined
  readonly batch: boolean
  readonly kept: boolean
  readonly busy: boolean
  /** The run under way that holds it, which its own run waits for; `null`: none. */
  readonly heldBy: string | null
  readonly launchable: Launchable
  readonly onToggle: () => void
  readonly onSwap: (picked: LabelledRef) => void
  readonly onRetry: () => void
}) => {
  const t = useT(CatalogWebMessages)
  const [swapping, setSwapping] = useState(false)
  const title = lookup?._tag === "Found" ? lookup.snapshot.title : ""
  return (
    <li className="flex min-w-0 flex-col gap-1 py-1">
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {batch ? (
          <Checkbox
            checked={kept}
            disabled={busy}
            aria-label={target.label}
            onChange={() => onToggle()}
          />
        ) : null}
        <TargetChip target={target} label={target.label} />
        {title === "" || title === target.label ? null : (
          <span className="min-w-0 truncate text-secondary">{title}</span>
        )}
        {lookup === undefined ? (
          <span className="flex items-center gap-1 text-tertiary">
            <DaiveLoader aria-hidden className="size-3.5 animate-rock" />
            {t("draft.reading", { target: target.label })}
          </span>
        ) : lookup._tag === "Gone" ? (
          <span className="flex flex-wrap items-center gap-x-2 text-waiting">
            <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
            {t("draft.unreadable", { target: target.label })}
            <Button size="sm" variant="link" onClick={onRetry}>
              {t("draft.retry")}
            </Button>
          </span>
        ) : null}
        {heldBy === null ? null : (
          <span className="flex flex-wrap items-center gap-x-1.5 text-waiting">
            <Hourglass aria-hidden className="size-3.5 shrink-0" />
            {t("draft.heldTarget")} ·
            <a
              href={hrefOf(runRoute(heldBy))}
              className="text-link hover:underline focus-visible:outline-2 focus-visible:outline-focus"
            >
              {t("draft.openRun")}
            </a>
          </span>
        )}
        {busy || swapping ? null : (
          <Button
            size="sm"
            variant="link"
            className="ml-auto"
            aria-label={t("draft.changeOf", { target: target.label })}
            onClick={() => setSwapping(true)}
          >
            {t("draft.change")}
          </Button>
        )}
      </span>
      {swapping ? (
        <TargetSwap
          launchable={launchable}
          onClose={() => setSwapping(false)}
          onPick={(picked) => {
            setSwapping(false)
            onSwap(picked)
          }}
        />
      ) : null}
    </li>
  )
}

/** A target planned for one run of the draft, or none (an action on no target). */
interface Planned {
  readonly snapshot: TargetSnapshot | null
  readonly plan: LaunchPlan
}

/** What the card plans of the draft as I correct it, and how to read it all again. */
interface DraftPlan {
  /** One per run, in the order of the targets kept; `null` while something is read. */
  readonly planned: ReadonlyArray<Planned> | null
  /** The targets read again, `null` while they are read. */
  readonly lookups: ReadonlyArray<TargetLookup> | null
  /** The workspace of the session, `null` when it is in none. */
  readonly home: string | null
  readonly refresh: () => void
}

/**
 * Plans the draft as I correct it, as the server will (`plan`, in the session's place for `Here`):
 * one plan per target kept, or one on no target; the targets read again, the reads the plans ask
 * performed. Nothing while the catalog or the session is not read (`menu`, `held` `undefined`).
 */
const useDraftPlan = ({
  launchable,
  menu,
  held,
  edits,
  reads,
  setReads,
}: {
  readonly launchable: Launchable | null
  readonly menu: { readonly catalog: CatalogSnapshot; readonly context: MenuContext } | null
  readonly held: Session | null | undefined
  readonly edits: DraftEdits
  readonly reads: Reads
  readonly setReads: Dispatch<SetStateAction<Reads>>
}): DraftPlan => {
  const refs = useMemo(() => edits.targets.map(({ kind, id }) => ({ kind, id })), [edits.targets])
  const lookupsRead = useTargets(refs)
  const refreshTargets = useAtomRefresh(targetsAtom(refsKey(refs)))
  const lookups = AsyncResult.isSuccess(lookupsRead) ? lookupsRead.value : null
  // `Here` is this session's folder, as the server plans it.
  const workspace = held?.workspace ?? null
  const worktree = held?.worktree ?? null
  const here = useMemo(() => hereOf({ workspace, worktree }), [workspace, worktree])
  const choices = useMemo(
    () => ({ inputs: edits.inputs, workspace: edits.workspace }),
    [edits.inputs, edits.workspace],
  )
  const unread = menu === null || launchable === null || held === undefined
  const planned = useMemo((): ReadonlyArray<Planned> | null => {
    if (unread) return null
    const base = {
      launchable,
      kinds: menu.context.kinds,
      workspaces: menu.context.workspaces,
      reads,
      choices,
      ...(here === undefined ? {} : { here }),
    }
    if (edits.targets.length === 0) {
      return [{ snapshot: null, plan: planLaunch({ ...base, targets: [] }) }]
    }
    if (lookups === null) return null
    return keptTargets(edits).flatMap((target) => {
      const found = lookups.find(
        (one) => one._tag === "Found" && refKey(one.snapshot.ref) === refKey(target),
      )
      return found?._tag === "Found"
        ? [{ snapshot: found.snapshot, plan: planLaunch({ ...base, targets: [found.snapshot] }) }]
        : []
    })
  }, [unread, launchable, menu, reads, choices, here, edits, lookups])
  const plans = useMemo(() => planned?.map((one) => one.plan) ?? [], [planned])
  useLaunchReads(plans, reads, setReads)
  return {
    planned,
    lookups,
    home: workspace,
    refresh: () => {
      setReads({})
      refreshTargets()
    },
  }
}

/**
 * The draft as I correct it, once the catalog and the session are read: its targets (kept or not,
 * read again, one changed in place), the workspace when it asks, the fields of its plan (each one
 * I changed marked, back to Claude's with `Alt+Backspace`), where it runs, its needs, and why I
 * changed it.
 */
const DraftForm = ({
  draft,
  launchable,
  menu,
  edits,
  initial,
  set,
  reads,
  plan: { planned, lookups, home, refresh },
  busy,
  mine = false,
}: {
  readonly draft: LaunchDraft
  readonly launchable: Launchable
  readonly menu: { readonly catalog: CatalogSnapshot; readonly context: MenuContext }
  readonly edits: DraftEdits
  readonly initial: DraftEdits
  readonly set: (edits: DraftEdits) => void
  readonly reads: Reads
  readonly plan: DraftPlan
  readonly busy: boolean
  /** My own launch (`@run-`): nothing is Claude's, so nothing is "changed" and nothing asks why. */
  readonly mine?: boolean
}) => {
  const t = useT(CatalogWebMessages)
  const batch = edits.targets.length > 1
  const [first] = planned ?? []
  const typed = useMemo(
    () => typedInputsOf(launchable, first?.snapshot?.ref.kind ?? ""),
    [launchable, first?.snapshot?.ref.kind],
  )
  const fields =
    first === undefined
      ? []
      : launchFieldsOf(
          launchable,
          first.plan,
          first.snapshot === null ? [] : [first.snapshot],
          reads,
          menu.catalog,
        )
          // In a batch, what I type goes to all; what comes from a target is each one's.
          .filter((field) => !batch || typed.has(field.name))
          .map((field) =>
            !mine && inputChanged(draft, edits, field.name)
              ? {
                  ...field,
                  help: (
                    <ChangedLine
                      name={field.name}
                      onReset={() => set(resetInput(draft, edits, field.name))}
                    />
                  ),
                }
              : field,
          )
  const allNeeds = (planned ?? []).flatMap((one) => one.plan.needs)
  const workspaceNeed = allNeeds.find(
    (need): need is Extract<Need, { readonly _tag: "Workspace" }> => need._tag === "Workspace",
  )
  // An action on a workspace, from a session in none: I pick the one it runs on.
  const picksTarget =
    edits.targets.length === 0 &&
    allNeeds.some((need) => need._tag === "Target" && need.kind === WORKSPACE_KIND)
  const sentences = needTexts(
    actionableNeeds(allNeeds, true).filter((need) => need._tag !== "TargetGone"),
    launchable,
    menu.catalog,
  ).filter(
    (one, index, all) =>
      all.findIndex((other) => JSON.stringify(other) === JSON.stringify(one)) === index,
  )
  const uncommitted = useUncommitted(first?.plan.placement)
  const at = first?.plan.placement?.workspace ?? null
  const away = at === null || at === home ? null : workspaceName(menu.context.workspaces, at)
  const placement = placementText(first?.plan.placement, uncommitted, away)
  const heldTargets = useHeldTargets(launchable, edits.targets)
  const changed = draftChanged(draft, edits, initial)
  const available = workspacesFor(launchable, menu.context.workspaces).filter(
    (one) => one.available,
  )

  return (
    <>
      {edits.targets.length === 0 ? null : (
        <ul aria-label={t("draft.targets")} className="flex flex-col divide-y divide-subtle">
          {edits.targets.map((target, index) => {
            const key = refKey(target)
            return (
              <TargetRow
                key={key}
                target={target}
                lookup={lookups?.find(
                  (one) => refKey(one._tag === "Found" ? one.snapshot.ref : one.ref) === key,
                )}
                batch={batch}
                kept={!edits.off.includes(key)}
                busy={busy}
                heldBy={batch ? (heldTargets.get(key) ?? null) : null}
                launchable={launchable}
                onToggle={() => set(toggleTarget(edits, key))}
                onSwap={(picked) => set(swapTarget(edits, index, picked))}
                onRetry={refresh}
              />
            )
          })}
        </ul>
      )}
      {picksTarget ? (
        <Select<string>
          aria-label={t("draft.pickWorkspace")}
          value={null}
          placeholder={t("pickWorkspace")}
          onChange={(id) =>
            set({
              ...edits,
              targets: [
                {
                  kind: WORKSPACE_KIND,
                  id,
                  label: available.find((one) => one.id === id)?.name ?? id,
                },
              ],
            })
          }
          options={available.map((one) => ({ value: one.id, label: one.name }))}
        />
      ) : null}
      {workspaceNeed === undefined ? null : (
        <WorkspaceNeedSelect
          need={workspaceNeed}
          value={edits.workspace}
          workspaces={menu.context.workspaces}
          onChange={(id) => set({ ...edits, workspace: id })}
        />
      )}
      {planned === null ? (
        <SkeletonText lines={2} />
      ) : first === undefined ? null : (
        <LaunchForm
          launchable={launchable}
          planned={first.plan}
          fields={fields}
          values={valuesOf(first.plan)}
          onInput={(name, value) => set({ ...edits, inputs: { ...edits.inputs, [name]: value } })}
          onChoose={(chosen) => set(chooseInto(edits, chosen))}
          preview
          needs={sentences}
        />
      )}
      {placement === null ? null : (
        <p className="text-secondary">
          <TextView text={placement} />
        </p>
      )}
      {launchable.effects === "external" ? (
        <p className="text-secondary">{t("actsOutside")}</p>
      ) : null}
      {changed && !mine ? (
        <Textarea
          aria-label={t("draft.note")}
          placeholder={t("draft.note")}
          maxLength={2000}
          value={edits.note}
          disabled={busy}
          onChange={(event) => set({ ...edits, note: event.target.value })}
          autosize={{ minRows: 1, maxRows: 4 }}
          className="px-2.5 py-1.5 text-small leading-5"
        />
      ) : null}
      {first === undefined || first.plan.request !== null ? null : (
        <MissingLine plan={first.plan} launchable={launchable} catalog={menu.catalog} />
      )}
    </>
  )
}

/** What keeps `Launch` inactive, when it is something to fill or to pick. */
const MissingLine = ({
  plan,
  launchable,
  catalog,
}: {
  readonly plan: LaunchPlan
  readonly launchable: Launchable
  readonly catalog: CatalogSnapshot
}) => {
  const t = useT(CatalogWebMessages)
  const show = useText()
  const readiness = readinessOf(plan, launchable, catalog)
  if (readiness._tag !== "Missing") return null
  return (
    <p className="flex items-center gap-1.5 text-waiting">
      <CircleDashed aria-hidden className="size-3.5 shrink-0" />
      <span>{t("missing", { items: readiness.items.map(show).join(" · ") })}</span>
    </p>
  )
}

/**
 * The card of a launch Claude drafted in a session (`core_launch`), a draft I correct before it
 * leaves: the action, Claude's words, its targets (a batch kept or left out one by one, a target
 * changed in place), the fields of its plan with what it still needs, the workspace when it asks,
 * where it runs and what it reaches. A field I changed says that Claude will know, and asks why.
 * `Launch` (`Mod+Enter`) sends the requests as the card plans them now, each with its `seen`;
 * `Don't launch` tells Claude why, if I say. It is answered here alone, by `AnswerLaunch`, never as
 * a permission; a second tab sees it launching. What I changed stays while the tab lives.
 */
export const LaunchCard = ({
  session,
  request,
  parked,
  id,
}: {
  readonly session: string
  readonly request: PermissionRequest
  readonly parked: boolean
  readonly id: string
}) => {
  const draft = request.launch
  if (draft === undefined) return null
  return <DraftCard session={session} request={request} draft={draft} parked={parked} id={id} />
}

const DraftCard = ({
  session,
  request,
  draft,
  parked,
  id,
}: {
  readonly session: string
  readonly request: PermissionRequest
  readonly draft: LaunchDraft
  readonly parked: boolean
  readonly id: string
}) => {
  const t = useT(CatalogWebMessages)
  const text = useText()
  const menu = useMenuContext()
  const held = useAtomValue(sessionAtom(session))
  const send = useAtomSet(answerLaunchAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState<"launch" | "deny" | null>(null)
  const [error, setError] = useState<Text | null>(null)
  const [reason, setReason] = useState("")
  const [reads, setReads] = useState<Reads>({})
  const [stored, setStored] = useAtom(launchDraftAtom(cardKey(session, request.id)))
  const sessionWorkspace = held?.workspace ?? null
  const initial = useMemo(() => editsOf(draft, sessionWorkspace), [draft, sessionWorkspace])
  const edits = stored ?? initial
  const root = useRef<HTMLElement | null>(null)
  const launchable =
    menu?.catalog.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(draft.subject),
    ) ?? null
  const plan = useDraftPlan({ launchable, menu, held, edits, reads, setReads })
  // The catalog is read and the action is not in it: only "Don't launch" stays.
  const gone = menu !== null && launchable === null
  const ready = menu !== null && launchable !== null && held !== undefined
  const launching = request.launching === true || pending === "launch"
  const busy = launching || pending !== null
  const kept = keptTargets(edits)
  const count = Math.max(1, kept.length)
  const action = text(draft.label)
  const title =
    count > 1 ? t("draft.titleMany", { action, count }) : `${t("draft.title")} · ${action}`

  // The requests as the card plans them now, each with its `seen`; `null` while one is not ready.
  const wanted = edits.targets.length === 0 ? 1 : kept.length
  const planned = plan.planned ?? []
  const requests: ReadonlyArray<LaunchRequest> | null =
    plan.planned === null || wanted === 0 || planned.some((one) => one.plan.request === null)
      ? null
      : planned.flatMap((one) =>
          one.plan.request === null ? [] : [{ ...one.plan.request, session }],
        )
  const launchReady = requests !== null && requests.length === wanted

  const answer = async (key: "launch" | "deny") => {
    if (busy) return
    const sent = key === "launch" && launchReady ? requests : null
    if (key === "launch" && sent === null) {
      // Something is missing: the cursor goes there.
      root.current
        ?.querySelector<HTMLElement>(".field-missing input, .field-missing textarea")
        ?.focus()
      return
    }
    setPending(key)
    setError(null)
    const note = edits.note.trim()
    const exit = await send({
      payload: {
        session,
        card: request.id,
        answer:
          sent !== null
            ? { _tag: "Launch", requests: sent, ...(note === "" ? {} : { note }) }
            : { _tag: "Decline", reason: reason.trim() },
      },
    })
    setPending(null)
    const failure = failureOf(exit)
    setError(failure?.text ?? null)
    if (failure?.stale === true) plan.refresh()
    if (failure === null) setStored(null)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      if (!event.repeat && !gone) void answer("launch")
      return
    }
    if (event.key === "Backspace" && event.altKey) {
      const name = changedFieldOf(event.target)
      if (name === null) return
      event.preventDefault()
      setStored(resetInput(draft, edits, name))
    }
  }

  return (
    <section
      ref={root}
      id={id}
      aria-label={title}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-2.5 rounded-xl border border-waiting-line bg-raised p-3 text-small shadow-xs outline-hidden"
    >
      <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <Zap aria-hidden className="size-4 shrink-0 text-waiting-dot" />
        <h3 className="font-semibold text-primary">{title}</h3>
        <span className="ml-auto font-mono text-mono-sm text-tertiary">
          <TextView text={kindLabelOf(menu?.catalog ?? null, draft.subject)} /> ·{" "}
          {draft.subject.name}
        </span>
      </header>
      {parked ? <Note icon={Hourglass}>{t("draft.parked")}</Note> : null}
      {draft.why === "" ? null : (
        <p className="flex flex-wrap items-baseline gap-x-2 text-primary">
          <q>{draft.why}</q>
          <span className="text-tertiary">{t("draft.words")}</span>
        </p>
      )}
      {ready && menu !== null && launchable !== null ? (
        <DraftForm
          draft={draft}
          launchable={launchable}
          menu={menu}
          edits={edits}
          initial={initial}
          set={setStored}
          reads={reads}
          plan={plan}
          busy={busy}
        />
      ) : gone ? null : (
        <SkeletonText lines={3} />
      )}
      {draft.outside ? <Note icon={TriangleAlert}>{t("draft.outside")}</Note> : null}
      {draft.unapproved === true ? (
        <Note icon={TriangleAlert}>{t("draft.changedScript")}</Note>
      ) : null}
      {gone ? <Note icon={TriangleAlert}>{t("draft.gone")}</Note> : null}
      <div className="flex flex-wrap items-start gap-2">
        <form
          className="flex min-w-48 flex-1 items-start gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void answer("deny")
          }}
        >
          <Textarea
            aria-label={t("draft.denyWhy")}
            placeholder={t("draft.denyWhy")}
            maxLength={2000}
            value={reason}
            disabled={launching}
            onChange={(event) => setReason(event.target.value)}
            autosize={{ minRows: 1, maxRows: 4 }}
            className="min-w-0 flex-1 px-2.5 py-1.5 text-small leading-5"
          />
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            icon={Ban}
            disabled={launching}
            pending={pending === "deny"}
          >
            {t("draft.deny")}
          </Button>
        </form>
        {gone ? null : (
          <Button
            variant="success-solid"
            size="sm"
            icon={Play}
            shortcut="Mod+Enter"
            disabled={busy || !ready || !launchReady}
            pending={launching}
            onClick={() => void answer("launch")}
          >
            {launching
              ? t("draft.launching")
              : count > 1
                ? t("draft.launchMany", { count })
                : t("draft.launch")}
          </Button>
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {launching ? t("draft.launching") : ""}
      </p>
      {error === null ? null : (
        <p role="alert" className="text-danger">
          <TextView text={error} />
        </p>
      )}
    </section>
  )
}

/**
 * The card of a launch of mine from a session's composer (`@run-`): the same draft as Claude's,
 * with nothing of Claude's in it (no words, nothing "changed", no note), its target the one of the
 * session it takes, and `Wake Claude when it ends` (off: the end goes with my next message).
 * `Launch` (`Mod+Enter`) sends `Launch { tell }` from the session; `Escape` closes it, asking first
 * when I changed a value, and gives the focus back to the composer (`onClose`).
 */
export const MyLaunchCard = ({
  session,
  subject,
  targets,
  onLaunched,
  onClose,
}: {
  readonly session: string
  readonly subject: Subject
  readonly targets: ReadonlyArray<LabelledRef>
  readonly onLaunched: (runs: ReadonlyArray<string>) => void
  readonly onClose: () => void
}) => {
  const t = useT(CatalogWebMessages)
  const text = useText()
  const menu = useMenuContext()
  const held = useAtomValue(sessionAtom(session))
  const send = useAtomSet(launchAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<Text | null>(null)
  const [reads, setReads] = useState<Reads>({})
  const [wake, setWake] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const launchable =
    menu?.catalog.launchables.find((one) => subjectKey(one.subject) === subjectKey(subject)) ?? null
  const draft = useMemo(
    (): LaunchDraft => ({
      subject,
      label: launchable?.label ?? literal(subject.name),
      why: "",
      asked: { inputs: {}, targets },
      planned: [],
      outside: false,
    }),
    [subject, targets, launchable?.label],
  )
  const sessionWorkspace = held?.workspace ?? null
  const initial = useMemo(() => editsOf(draft, sessionWorkspace), [draft, sessionWorkspace])
  const [stored, setStored] = useState<DraftEdits | null>(null)
  const edits = stored ?? initial
  const root = useRef<HTMLElement | null>(null)
  const plan = useDraftPlan({ launchable, menu, held, edits, reads, setReads })
  const gone = menu !== null && launchable === null
  const ready = menu !== null && launchable !== null && held !== undefined
  const action = text(draft.label)
  const title = `${t("draft.title")} · ${action}`
  const [first] = plan.planned ?? []
  const request = first?.plan.request ?? null
  const changed = stored !== null && JSON.stringify(stored) !== JSON.stringify(initial)

  // Focused as it opens: from the `@run-` list to `Launch`, by the keyboard alone.
  useEffect(() => {
    root.current?.focus()
  }, [])

  const launch = async () => {
    if (pending) return
    if (request === null) {
      // Something is missing: the cursor goes there.
      root.current
        ?.querySelector<HTMLElement>(".field-missing input, .field-missing textarea")
        ?.focus()
      return
    }
    setPending(true)
    setError(null)
    const exit = await send({
      payload: { request: { ...request, session }, tell: wake ? "wake" : "next" },
    })
    setPending(false)
    const failure = failureOf(exit)
    setError(failure?.text ?? null)
    if (failure?.stale === true) plan.refresh()
    if (Exit.isSuccess(exit)) onLaunched([exit.value.run.id])
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      if (!event.repeat && !gone) void launch()
      return
    }
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      if (pending) return
      if (changed && !confirming) setConfirming(true)
      else onClose()
    }
  }

  return (
    <section
      ref={root}
      aria-label={title}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-2.5 rounded-xl border border-default bg-raised p-3 text-small shadow-xs outline-hidden focus-visible:border-focus"
    >
      <header className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <Play aria-hidden className="size-4 shrink-0 text-secondary" />
        <h3 className="font-semibold text-primary">{title}</h3>
        <span className="ml-auto font-mono text-mono-sm text-tertiary">
          <TextView text={kindLabelOf(menu?.catalog ?? null, subject)} /> · {subject.name}
        </span>
      </header>
      {ready && menu !== null && launchable !== null ? (
        <DraftForm
          draft={draft}
          launchable={launchable}
          menu={menu}
          edits={edits}
          initial={initial}
          set={setStored}
          reads={reads}
          plan={plan}
          busy={pending}
          mine
        />
      ) : gone ? null : (
        <SkeletonText lines={3} />
      )}
      {gone ? <Note icon={TriangleAlert}>{t("draft.gone")}</Note> : null}
      {confirming ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-waiting">
          <span className="min-w-0 flex-1">{t("draft.discard")}</span>
          <Button size="sm" variant="secondary" onClick={() => setConfirming(false)}>
            {t("draft.keep")}
          </Button>
          <Button size="sm" variant="ghost" shortcut="Escape" onClick={onClose}>
            {t("draft.discardYes")}
          </Button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Checkbox
          checked={wake}
          disabled={pending || gone}
          label={t("draft.wake")}
          onChange={(checked) => setWake(checked)}
        />
        <span className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="secondary" disabled={pending} onClick={onClose}>
            {t("draft.close")}
          </Button>
          {gone ? null : (
            <Button
              variant="success-solid"
              size="sm"
              icon={Play}
              shortcut="Mod+Enter"
              disabled={pending || !ready || request === null}
              pending={pending}
              onClick={() => void launch()}
            >
              {pending ? t("draft.launching") : t("draft.launch")}
            </Button>
          )}
        </span>
      </div>
      <p aria-live="polite" className="sr-only">
        {pending ? t("draft.launching") : ""}
      </p>
      {error === null ? null : (
        <p role="alert" className="text-danger">
          <TextView text={error} />
        </p>
      )}
    </section>
  )
}
