import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Banner, Button, StatusBadge } from "@daive/sdk/ui"
import { navigate, useHost } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { TriangleAlert } from "lucide-react"
import { LinearMessages } from "../../messages.ts"
import type { Drift, Issue } from "../../shared/index.ts"
import { dismissDriftAtom } from "../data/linear.ts"

/**
 * What changed in Linear while Claude works on an issue: a chip in its row, a banner on its page,
 * and `Tell the session` (`t`), which puts a sentence in the session's composer without sending
 * it. The sentence names the fields, the states and the time: never the text Linear holds.
 */

/** How long `Tell the session` tries to reach the composer of the session it opened. */
const INSERT_WITHIN = 3_000
const INSERT_EVERY = 100

/**
 * The words of a drift: its lines as the banner says them (`State In Progress → Canceled ·
 * Description edited`), and the sentence for the session (`ENG-31 changed in Linear at 14:02: state
 * In Progress → Canceled, description edited. Read the issue again before going on.`).
 */
export const useDriftWords = () => {
  const t = useT(LinearMessages)
  return {
    lines: (drift: Drift): ReadonlyArray<string> =>
      drift.fields.map((field) =>
        field === "state" && drift.from !== null && drift.to !== null
          ? t("drift.state", { from: drift.from.name, to: drift.to.name })
          : t(`drift.field.${field}`),
      ),
    sentence: (key: string, drift: Drift): string =>
      t("drift.sentence", {
        key,
        at: drift.at,
        changes: drift.fields
          .map((field) =>
            field === "state"
              ? drift.from !== null && drift.to !== null
                ? t("drift.part.state", { from: drift.from.name, to: drift.to.name })
                : t("drift.part.stateMoved")
              : t(`drift.part.${field}`),
          )
          .join(", "),
      }),
  }
}

/** The chip of a row whose issue changed under an agent. */
export const DriftChip = () => {
  const t = useT(LinearMessages)
  return <StatusBadge tone="warning" icon={TriangleAlert} label={t("drift.chip")} />
}

/**
 * `Tell the session`: opens the session that works on the issue and puts the sentence in its
 * composer, never sent; once it is there, the drift is taken away. Said when the composer cannot
 * be reached.
 */
export const useTellSession = () => {
  const words = useDriftWords()
  const host = useHost()
  const dismiss = useAtomSet(dismissDriftAtom)
  return (issue: Pick<Issue, "id" | "key">, drift: Drift) => {
    const session = drift.sessions[0]
    if (session === undefined) return
    const text = words.sentence(issue.key, drift)
    const told = () => {
      dismiss({ payload: { ids: [issue.id] } })
      host.toast({ title: LinearMessages.text("drift.told"), tone: "success" })
    }
    if (host.composer.insert(session, text, { focus: true })) return told()
    navigate(`/sessions/${session}`)
    const deadline = Date.now() + INSERT_WITHIN
    const retry = () => {
      if (host.composer.insert(session, text, { focus: true })) return told()
      if (Date.now() < deadline) {
        setTimeout(retry, INSERT_EVERY)
        return
      }
      host.toast({ title: LinearMessages.text("drift.notTold"), tone: "danger" })
    }
    setTimeout(retry, INSERT_EVERY)
  }
}

/** The banner of an issue's page: what changed and when, `Tell the session t`, `Dismiss`. */
export const DriftNote = ({
  issue,
  drift,
}: {
  readonly issue: Pick<Issue, "id" | "key">
  readonly drift: Drift
}) => {
  const t = useT(LinearMessages)
  const formatters = useFormatters()
  const words = useDriftWords()
  const tell = useTellSession()
  const dismiss = useAtomSet(dismissDriftAtom)
  return (
    <Banner
      tone="warning"
      icon={TriangleAlert}
      actions={
        <>
          <Button
            size="sm"
            variant="secondary"
            shortcut="t"
            disabled={drift.sessions.length === 0}
            onClick={() => tell(issue, drift)}
          >
            {t("drift.tell")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => dismiss({ payload: { ids: [issue.id] } })}
          >
            {t("drift.dismiss")}
          </Button>
        </>
      }
    >
      <span className="flex flex-col gap-0.5">
        <span className="font-medium">
          {t("drift.title")} · {formatters.time(drift.at)}
        </span>
        <span>{words.lines(drift).join(" · ")}</span>
      </span>
    </Banner>
  )
}
