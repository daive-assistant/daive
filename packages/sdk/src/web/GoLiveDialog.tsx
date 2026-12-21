import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Hand, SquarePen, Terminal, TriangleAlert, Zap } from "lucide-react"
import { useEffect, useId, useRef, useState } from "react"
import { type RuleView, ruleKeyOf, seenOf, type WouldDo } from "../contracts/index.ts"
import { TextView, useT } from "../i18n/react.tsx"
import { Banner, Button, Dialog, RadioGroup, SkeletonText, toast } from "../ui/index.ts"
import { ruleViewAtom } from "./automations.ts"
import { causeTextOf, DaiveClient } from "./client.ts"
import { dryRunRuleAtom, dryRunsAtom, dryRunsKeyOf, heldWritesAtom } from "./dryRuns.ts"
import { SdkWebMessages } from "./messages.ts"

/** My yes to a rule starting alone, on what I saw. */
const allowAloneAtom = DaiveClient.mutation("AllowAlone")
/** The rule asks me first. */
const askFirstAtom = DaiveClient.mutation("AskFirst")

/** How a rule goes live: it asks me before each run, or starts alone. */
type LiveAs = "ask" | "alone"

/** The name of a rule as shown: its id when it has none. */
const nameOf = (rule: RuleView): string => (rule.name.trim() === "" ? rule.id : rule.name)

/** What Claude Code asked for, as it can be read: a command, or its input as JSON. */
const commandOf = (input: string): string | null => {
  try {
    const parsed: unknown = JSON.parse(input)
    if (typeof parsed === "object" && parsed !== null && "command" in parsed) {
      return typeof parsed.command === "string" ? parsed.command : null
    }
  } catch {
    // Cut, or not JSON.
  }
  return null
}

/** One write held, in one line: what a live run would have done, never its whole text. */
export const HeldWriteLine = ({ item }: { readonly item: WouldDo }) => {
  const t = useT(SdkWebMessages)
  const command = item.asked === null ? null : commandOf(item.asked.input)
  const Icon = command !== null ? Terminal : SquarePen
  return (
    <li className="flex min-w-0 items-start gap-2">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-secondary" />
      <span className="min-w-0 break-words text-primary">
        {item.preview !== null ? (
          <>
            <TextView text={item.preview.label} />
            {item.preview.target === null ? null : (
              <span className="text-secondary"> · {item.preview.target.label}</span>
            )}
          </>
        ) : command !== null ? (
          <span className="font-mono text-mono-sm">{t("dryRuns.runCommand", { command })}</span>
        ) : (
          t("dryRuns.useTool", { tool: item.name })
        )}
      </span>
    </li>
  )
}

/** What the last dry run held, five lines at most. */
const LastHeld = ({ run }: { readonly run: string }) => {
  const t = useT(SdkWebMessages)
  const result = useAtomValue(heldWritesAtom(run))
  if (AsyncResult.isFailure(result))
    return <p className="text-secondary">{t("dryRuns.heldError")}</p>
  if (!AsyncResult.isSuccess(result)) return <SkeletonText lines={2} />
  const { items, dropped } = result.value
  if (items.length === 0 && dropped === 0) {
    return <p className="text-secondary">{t("goLive.lastNothing")}</p>
  }
  const more = items.length - 5 + dropped
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-secondary">{t("goLive.lastWould")}</p>
      <ul className="flex flex-col gap-1">
        {items.slice(0, 5).map((item) => (
          <HeldWriteLine key={item.id} item={item} />
        ))}
      </ul>
      {more > 0 ? (
        <p className="text-small text-secondary">{t("dryRuns.more", { count: more })}</p>
      ) : null}
    </div>
  )
}

/**
 * The proofs of a rule's dry runs, read when the dialog opens: what they add up to, whether its
 * action changed since the last one (`digest`, against what it would start now), what that one
 * would have done.
 */
const Proofs = ({
  owner,
  rule,
  view,
}: {
  readonly owner: string
  readonly rule: string
  readonly view: RuleView | null | undefined
}) => {
  const t = useT(SdkWebMessages)
  const [opened] = useState(() => String(Date.now()))
  const dryRuns = useAtomValue(dryRunsAtom(dryRunsKeyOf(owner, rule, opened)))
  if (AsyncResult.isFailure(dryRuns)) return <p className="text-secondary">{t("dryRuns.error")}</p>
  if (!AsyncResult.isSuccess(dryRuns)) {
    return (
      <span role="status" aria-label={t("dryRuns.loading")}>
        <SkeletonText lines={3} />
      </span>
    )
  }
  if (dryRuns.value.total === 0) return <p className="text-secondary">{t("goLive.noneYet")}</p>
  const sight = view?.sight ?? null
  const last = dryRuns.value.runs[0]
  const changed = last !== undefined && sight !== null && last.run.digest !== sight.digest
  return (
    <>
      <p className="text-primary tabular-nums">
        {t("dryRuns.summary", {
          total: dryRuns.value.total,
          held: dryRuns.value.held,
          failed: dryRuns.value.failed,
          cost: dryRuns.value.costUsd,
          since: 0,
        })}
      </p>
      {changed ? (
        <Banner tone="warning" icon={TriangleAlert}>
          {t("goLive.changed")}
        </Banner>
      ) : null}
      {last === undefined ? null : <LastHeld run={last.run.id} />}
    </>
  )
}

export interface GoLiveDialogProps {
  /** Who saved the rule: a plugin's id, or `core` for one of mine. */
  readonly owner: string
  /** Its id in its owner. */
  readonly rule: string
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  /** Opened by a shortcut: what puts the focus back once it closed. */
  readonly returnFocus?: (() => void) | undefined
}

/**
 * Go live, for a rule that starts as a dry run: the proofs first (its dry runs, the writes they
 * held, those that failed, what they cost, whether its action changed since the last one, what
 * that one would have done), then how it starts from now on: it asks me before each run (chosen),
 * or alone, on what I see of it now. Its writes outside still ask me each time. Done, a toast says
 * it is live, with Undo, which makes it a dry run again. `⌘↵` goes live.
 */
export const GoLiveDialog = ({
  owner,
  rule,
  open,
  onOpenChange,
  returnFocus,
}: GoLiveDialogProps) => {
  const t = useT(SdkWebMessages)
  const view = useAtomValue(ruleViewAtom(ruleKeyOf({ owner, id: rule })))
  const allow = useAtomSet(allowAloneAtom, { mode: "promiseExit" })
  const ask = useAtomSet(askFirstAtom, { mode: "promiseExit" })
  const again = useAtomSet(dryRunRuleAtom, { mode: "promiseExit" })
  const [as, setAs] = useState<LiveAs>("ask")
  const [pending, setPending] = useState(false)
  const [refused, setRefused] = useState<ReturnType<typeof causeTextOf> | null>(null)
  const titleId = useId()
  const goRef = useRef<() => void>(() => undefined)

  useEffect(() => {
    if (!open) return
    setAs("ask")
    setRefused(null)
  }, [open])

  const sight = view?.sight ?? null
  const goLive = async () => {
    if (pending || view == null) return
    if (as === "alone" && sight === null) return
    setPending(true)
    setRefused(null)
    const exit =
      as === "alone" && sight !== null
        ? await allow({ payload: { owner, rule, seen: seenOf(sight) } })
        : await ask({ payload: { owner, rule } })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setRefused(causeTextOf(exit.cause))
      return
    }
    onOpenChange(false)
    toast({
      tone: "success",
      icon: as === "alone" ? Zap : Hand,
      title: t("goLive.done"),
      action: {
        label: t("goLive.undo"),
        onClick: () =>
          void again({ payload: { owner, rule } }).then((undone) =>
            toast(
              Exit.isSuccess(undone)
                ? { tone: "info", title: t("goLive.undone") }
                : { tone: "danger", title: t("goLive.undoFailed") },
            ),
          ),
      },
    })
  }
  goRef.current = () => void goLive()

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.isComposing) return
      event.preventDefault()
      goRef.current()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open])

  const name = view == null ? rule : nameOf(view)
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      returnFocus={returnFocus}
      title={t("goLive.title", { rule: name })}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t("goLive.cancel")}
          </Button>
          <Button
            variant="primary"
            pending={pending}
            disabled={view == null || (as === "alone" && sight === null)}
            shortcut="Mod+Enter"
            showShortcut
            onClick={() => void goLive()}
          >
            {t("goLive.confirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {open ? <Proofs owner={owner} rule={rule} view={view} /> : null}
        <div className="flex flex-col gap-2">
          <h3 id={titleId} className="text-body font-medium text-primary">
            {t("goLive.from")}
          </h3>
          <RadioGroup<LiveAs>
            aria-labelledby={titleId}
            value={as}
            onChange={setAs}
            disabled={pending}
            options={[
              { value: "ask", label: t("goLive.ask"), icon: Hand },
              {
                value: "alone",
                label: t("goLive.alone"),
                icon: Zap,
                ...(sight === null ? { disabledReason: t("goLive.aloneGone") } : {}),
              },
            ]}
          />
          <p className="text-small text-secondary">{t("goLive.stillAsks")}</p>
        </div>
        {refused === null ? null : (
          <p role="alert" className="text-small text-danger">
            <TextView text={refused} />
          </p>
        )}
      </div>
    </Dialog>
  )
}
