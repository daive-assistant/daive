import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Checkbox, Dialog, StatusBadge } from "@daive/sdk/ui"
import { causeTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { CircleCheck, CircleHelp, CircleX, LoaderCircle, RefreshCw } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { LinearMessages } from "../../messages.ts"
import {
  type ChangeResult,
  gapToOf,
  type IssueChange,
  type IssueItem,
} from "../../shared/index.ts"
import { applyAtom, ignoreGapsAtom } from "../data/linear.ts"
import { gapChangeOf } from "../model/changes.ts"
import { tellRefused, useIssueWrites } from "./useIssueWrites.tsx"

/**
 * The card « Update Linear » (`u` on a row, `Shift+U` for all): each gap Linear is behind on, with
 * what Daive saw. Certain ones are checked in advance, guessed ones never. `Update` sends the
 * checked ones through the one door of my writes (`Mod+Enter`), and each line then says how it
 * ended; a line that failed blocks none of the others. `Ignore selected` silences the checked
 * gaps as long as each stays the same. The card closes itself 2 s after every line is updated.
 */

/** How long the card stays once every line is updated. */
const CLOSES_AFTER_MS = 2_000

/** How a line ended, or that it is on its way. */
type Outcome = ChangeResult | "sending"

/** What a gap proposes, in words: a move of its state (and me), or a link to attach. */
const ProposalText = ({ item }: { readonly item: IssueItem }) => {
  const t = useT(LinearMessages)
  const gap = item.gap
  if (gap === null) return null
  if (gap.kind === "link") return <>{t("behind.attach", { title: gap.attach?.title ?? "" })}</>
  const states = { from: item.issue.state.name, to: gap.to?.name ?? "" }
  return <>{gap.assignMe ? t("behind.startAssign", states) : t("behind.start", states)}</>
}

/** How a line ended: an icon, a word and a tone. */
const OutcomeBadge = ({ outcome }: { readonly outcome: Outcome }) => {
  const t = useT(LinearMessages)
  if (outcome === "sending") {
    return (
      <StatusBadge
        tone="working"
        icon={LoaderCircle}
        spinning
        label={t("behind.sending")}
        iconOnly
      />
    )
  }
  switch (outcome.outcome) {
    case "done":
      return <StatusBadge tone="success" icon={CircleCheck} label={t("behind.updated")} />
    case "moved":
      return (
        <StatusBadge
          tone="waiting"
          icon={RefreshCw}
          label={
            outcome.message === null ? t("write.failed") : <TextView text={outcome.message} />
          }
        />
      )
    case "refused":
      return (
        <StatusBadge
          tone="danger"
          icon={CircleX}
          label={
            <>
              {t("behind.refused")}{" "}
              {outcome.message === null ? null : <TextView text={outcome.message} />}
            </>
          }
        />
      )
    case "unknown":
      return <StatusBadge tone="waiting" icon={CircleHelp} label={t("write.unknown")} />
  }
}

export const UpdateLinearDialog = ({
  items: initial,
  onClose,
}: {
  /** The issues with a gap, as the card opened on them: kept while it is open. */
  readonly items: ReadonlyArray<IssueItem>
  readonly onClose: () => void
}) => {
  const t = useT(LinearMessages)
  const [items] = useState(() => initial.filter((one) => one.gap !== null))
  const [checked, setChecked] = useState<ReadonlySet<string>>(
    () => new Set(items.filter((one) => one.gap?.certain === true).map((one) => one.issue.id)),
  )
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, Outcome>>(new Map())
  const [ignoring, setIgnoring] = useState(false)
  const run = useAtomSet(applyAtom, { mode: "promiseExit" })
  const ignore = useAtomSet(ignoreGapsAtom, { mode: "promiseExit" })
  const writes = useIssueWrites()
  const me = writes.ready?.me?.id ?? null
  const sending = [...outcomes.values()].some((one) => one === "sending")
  // A line already updated is not sent again; one that failed may be.
  const open = items.filter((one) => {
    const outcome = outcomes.get(one.issue.id)
    return outcome === undefined || (outcome !== "sending" && outcome.outcome !== "done")
  })
  const picked = open.filter((one) => checked.has(one.issue.id))

  const update = useCallback(() => {
    if (sending || picked.length === 0) return
    // Writing off, or a team the key cannot write in: said at the gesture, nothing leaves.
    const refused = writes.refusalOf(picked.map((one) => one.issue))
    if (refused !== null) {
      tellRefused(refused)
      return
    }
    const sent: Array<{ readonly id: string; readonly change: IssueChange }> = []
    for (const one of picked) {
      const change = one.gap === null ? null : gapChangeOf(one.issue, one.gap, me)
      if (change !== null) sent.push({ id: one.issue.id, change })
    }
    if (sent.length === 0) return
    setOutcomes((now) => new Map([...now, ...sent.map((one) => [one.id, "sending"] as const)]))
    void run({ payload: { changes: sent.map((one) => one.change) } }).then((exit) => {
      if (Exit.isFailure(exit)) {
        setOutcomes((now) => new Map([...now].filter(([id]) => !sent.some((one) => one.id === id))))
        tellRefused(causeTextOf(exit.cause))
        return
      }
      setOutcomes(
        (now) =>
          new Map([
            ...now,
            ...sent.flatMap((one, at) => {
              const result = exit.value[at]
              return result === undefined ? [] : [[one.id, result] as const]
            }),
          ]),
      )
    })
  }, [sending, picked, writes, me, run])

  const ignoreSelected = () => {
    if (ignoring || picked.length === 0) return
    setIgnoring(true)
    const silenced = picked.flatMap((one) => {
      const gap = one.gap
      if (gap === null) return []
      return [{ id: one.issue.id, kind: gap.kind, to: gapToOf(gap) }]
    })
    void ignore({ payload: { items: silenced } }).then((exit) => {
      setIgnoring(false)
      if (Exit.isFailure(exit)) {
        tellRefused(causeTextOf(exit.cause))
        return
      }
      onClose()
    })
  }

  // Every line updated: the card closes itself.
  const allDone =
    items.length > 0 &&
    items.every((one) => {
      const outcome = outcomes.get(one.issue.id)
      return outcome !== undefined && outcome !== "sending" && outcome.outcome === "done"
    })
  useEffect(() => {
    if (!allDone) return
    const timer = setTimeout(onClose, CLOSES_AFTER_MS)
    return () => clearTimeout(timer)
  }, [allDone, onClose])

  // `Mod+Enter`, wherever the focus is in the card, sends it.
  const latest = useRef(update)
  latest.current = update
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        latest.current()
      }
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [])

  return (
    <Dialog
      open
      size="lg"
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      title={t("behind.title")}
      description={items.length === 0 ? t("behind.none") : t("behind.intro")}
      footerStatus={<span className="text-small text-tertiary">{t("behind.notify")}</span>}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={ignoreSelected}
            disabled={picked.length === 0 || sending}
            pending={ignoring}
          >
            {t("behind.ignore")}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button
            onClick={update}
            disabled={picked.length === 0}
            pending={sending}
            shortcut="Mod+Enter"
            showShortcut
          >
            {t("behind.send", { count: picked.length })}
          </Button>
        </>
      }
    >
      <ul className="flex flex-col gap-2">
        {items.map((one) => {
          const outcome = outcomes.get(one.issue.id)
          const finished = outcome !== undefined && outcome !== "sending"
          const done = finished && outcome.outcome === "done"
          return (
            <li key={one.issue.id} className="flex min-w-0 items-start gap-3 text-sm">
              <Checkbox
                aria-label={one.issue.key}
                checked={checked.has(one.issue.id) && !done}
                disabled={done || outcome === "sending"}
                onChange={(on) =>
                  setChecked((now) => {
                    const next = new Set(now)
                    if (on) next.add(one.issue.id)
                    else next.delete(one.issue.id)
                    return next
                  })
                }
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2">
                  <span className="font-medium text-primary">{one.issue.key}</span>
                  <span className="text-secondary">
                    <ProposalText item={one} />
                  </span>
                </span>
                {one.gap === null ? null : (
                  <span className="text-small text-tertiary">
                    <TextView text={one.gap.evidence} />
                  </span>
                )}
              </span>
              {outcome === undefined ? null : <OutcomeBadge outcome={outcome} />}
            </li>
          )
        })}
      </ul>
    </Dialog>
  )
}
