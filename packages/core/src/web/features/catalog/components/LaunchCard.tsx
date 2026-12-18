import {
  type LaunchDraft,
  LaunchRefused,
  type PermissionRequest,
  subjectKey,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, Textarea } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { Ban, Hourglass, Play, TriangleAlert, Zap } from "lucide-react"
import { type KeyboardEvent, type ReactNode, useState } from "react"
import { answerLaunchAtom } from "../data/catalog.ts"
import { useMenuContext } from "../data/useCatalog.ts"
import { CatalogWebMessages } from "../messages.ts"
import { checkoutText, kindLabelOf } from "../model/launchModel.ts"
import { TargetChip } from "./TargetChip.tsx"

/** A value Claude gave an input, as one line. */
const shown = (value: unknown): string =>
  typeof value === "string" ? value : value === null ? "" : JSON.stringify(value)

/** Where the draft runs: this session's folder, its own worktree, or the checkout it names. */
const placementText = (draft: LaunchDraft): Text | null => {
  const checkout = draft.planned[0]?.placement.checkout
  if (checkout === undefined) return null
  switch (checkout._tag) {
    case "Main":
    case "Existing":
      return CatalogWebMessages.text("draft.here")
    case "Isolated":
      return CatalogWebMessages.text("draft.apart", { base: checkout.base ?? checkout.branch })
    case "Branch":
      return checkoutText(checkout)
  }
}

/** Why my answer failed: the launch's own refusal, else the server's words, else no answer. */
const failureOf = (exit: Exit.Exit<unknown, unknown>): Text | null => {
  if (Exit.isSuccess(exit)) return null
  const error = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
  if (error instanceof LaunchRefused) {
    return error.needs.some((need) => need._tag === "Changed")
      ? CatalogWebMessages.text("draft.stale")
      : error.message
  }
  return failureTextOf(exit) ?? CatalogWebMessages.text("draft.noAnswer")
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

/**
 * The card of a launch Claude drafted in a session (`core_launch`), read only: the action, Claude's
 * words, its targets and values, where it runs and what it reaches. `Launch` (`Mod+Enter`) launches
 * the draft as the server planned it; `Don't launch` tells Claude why, if I say. It is answered here
 * alone, by `AnswerLaunch`, never as a permission; a second tab sees it launching.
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
  const t = useT(CatalogWebMessages)
  const text = useText()
  const menu = useMenuContext()
  const send = useAtomSet(answerLaunchAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState<"launch" | "deny" | null>(null)
  const [error, setError] = useState<Text | null>(null)
  const [reason, setReason] = useState("")
  const draft = request.launch
  if (draft === undefined) return null
  const launchable = menu?.catalog.launchables.find(
    (one) => subjectKey(one.subject) === subjectKey(draft.subject),
  )
  // The catalog is read and the action is not in it: only "Don't launch" stays.
  const gone = menu !== null && launchable === undefined
  const launching = request.launching === true || pending === "launch"
  const busy = launching || pending !== null
  const count = draft.planned.length
  const action = text(draft.label)
  const title =
    count > 1 ? t("draft.titleMany", { action, count }) : `${t("draft.title")} · ${action}`
  const placement = placementText(draft)
  const answer = async (key: "launch" | "deny") => {
    if (busy) return
    setPending(key)
    setError(null)
    const exit = await send({
      payload: {
        session,
        card: request.id,
        answer:
          key === "launch"
            ? { _tag: "Launch", requests: draft.planned.map((one) => one.request) }
            : { _tag: "Decline", reason: reason.trim() },
      },
    })
    setPending(null)
    setError(failureOf(exit))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return
    event.preventDefault()
    if (!event.repeat && !gone) void answer("launch")
  }
  return (
    <section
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
      {draft.asked.targets.length === 0 ? null : (
        <ul className="flex flex-wrap gap-1.5">
          {draft.asked.targets.map((target) => (
            <li key={`${target.kind}:${target.id}`}>
              <TargetChip target={target} label={target.label} />
            </li>
          ))}
        </ul>
      )}
      {Object.keys(draft.asked.inputs).length === 0 ? null : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {Object.entries(draft.asked.inputs).map(([name, value]) => (
            <div key={name} className="contents">
              <dt className="text-secondary">{name}</dt>
              <dd className="min-w-0 break-words font-mono text-mono-sm text-primary">
                {shown(value)}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {placement === null ? null : (
        <p className="text-secondary">
          <TextView text={placement} />
        </p>
      )}
      {launchable?.effects === "external" ? (
        <p className="text-secondary">{t("actsOutside")}</p>
      ) : null}
      {draft.outside ? <Note icon={TriangleAlert}>{t("draft.outside")}</Note> : null}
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
            disabled={busy}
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
