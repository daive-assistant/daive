import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Banner, Button, Diff, parsePatch } from "@daive/sdk/ui"
import { navigate, useHost } from "@daive/sdk/web"
import { RegistryContext, useAtomSet } from "@effect/atom-react"
import { AsyncResult, type AtomRegistry } from "effect/reactivity"
import { TriangleAlert } from "lucide-react"
import { useContext, useMemo } from "react"
import { NotionMessages } from "../../messages.ts"
import { type Drift, type NotionPage, type PageDetail, pageNameOf } from "../../shared/index.ts"
import { dismissDriftAtom, pageAtom } from "../data/notion.ts"

/**
 * What changed in Notion while Claude works on a page: the banner of its page, and `Tell the
 * session` (`t`), which puts a sentence in the session's composer without sending it. The sentence
 * names the page by its key, what moved and when: never the title nor the text Notion holds.
 */

/** How long `Tell the session` tries to read the page, then to reach the composer it opened. */
const WITHIN = 3_000
const INSERT_EVERY = 100

/** The most lines of the difference shown before I ask for the rest. */
const LINES_AT_MOST = 40

/** The page `id` as Daive holds it, read once; `null` when it cannot be. */
const detailOf = (
  registry: AtomRegistry.AtomRegistry,
  id: string,
  then: (detail: PageDetail | null) => void,
): void => {
  const now = registry.get(pageAtom(id))
  // At once when it is on screen: the key I pressed is still being handled.
  if (AsyncResult.isSuccess(now)) {
    then(now.value)
    return
  }
  let ended = false
  const end = (detail: PageDetail | null) => {
    if (ended) return
    ended = true
    clearTimeout(timer)
    then(detail)
    // After `then`: `stop` is not known yet when the first value comes at once.
    queueMicrotask(() => stop())
  }
  const timer = setTimeout(() => end(null), WITHIN)
  const stop = registry.subscribe(
    pageAtom(id),
    (result) => {
      if (AsyncResult.isSuccess(result)) end(result.value)
      else if (AsyncResult.isFailure(result) && !result.waiting) end(null)
    },
    { immediate: true },
  )
}

/** Takes the change of the page `id` away, even when what asked for it is gone from the screen. */
const dismiss = (registry: AtomRegistry.AtomRegistry, id: string): void => {
  let asked = false
  const stop = registry.subscribe(dismissDriftAtom, (result) => {
    if (asked && !result.waiting && !AsyncResult.isInitial(result)) queueMicrotask(() => stop())
  })
  asked = true
  registry.set(dismissDriftAtom, { payload: { id } })
}

/**
 * `Tell the session` (`t`): opens the session that read the page and puts the sentence in its
 * composer, never sent; once it is there, the change is taken away. Said when the composer cannot
 * be reached. From a page's id alone, since a row does not hold what changed.
 */
export const useTellSession = (): ((page: string) => void) => {
  const t = useT(NotionMessages)
  const host = useHost()
  const registry = useContext(RegistryContext)
  return (id) => {
    const notTold = () =>
      host.toast({ title: NotionMessages.text("drift.unreachable"), tone: "danger" })
    detailOf(registry, id, (detail) => {
      if (detail === null) return notTold()
      const { page, drift } = detail
      // I reacted already, from another window.
      if (drift === null) return
      const session = drift.sessions[0]
      if (session === undefined) return notTold()
      const sentence = t("drift.sentence", {
        key: pageNameOf(page),
        at: drift.at,
        changes: drift.fields.map((field) => t(`drift.part.${field}`)).join(", "),
      })
      const insert = () => {
        if (!host.composer.insert(session, sentence, { focus: true })) return false
        dismiss(registry, id)
        host.toast({ title: NotionMessages.text("drift.told"), tone: "success" })
        return true
      }
      if (insert()) return
      navigate(`/sessions/${session}`)
      const deadline = Date.now() + WITHIN
      const retry = () => {
        if (insert()) return
        if (Date.now() < deadline) setTimeout(retry, INSERT_EVERY)
        else notTold()
      }
      setTimeout(retry, INSERT_EVERY)
    })
  }
}

/** The banner of a page: what changed and when, its lines, `Tell the session t`, `Dismiss`. */
export const DriftNote = ({
  page,
  drift,
}: {
  readonly page: NotionPage
  readonly drift: Drift
}) => {
  const t = useT(NotionMessages)
  const formatters = useFormatters()
  const tell = useTellSession()
  const dismissDrift = useAtomSet(dismissDriftAtom)
  const hunks = useMemo(() => parsePatch(drift.patch), [drift.patch])
  return (
    <div className="flex min-w-0 flex-col gap-2">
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
              onClick={() => tell(page.id)}
            >
              {t("drift.tell")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => dismissDrift({ payload: { id: page.id } })}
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
          <span>{drift.fields.map((field) => t(`drift.field.${field}`)).join(" · ")}</span>
        </span>
      </Banner>
      {hunks.length === 0 ? null : (
        <Diff hunks={hunks} numbered={false} wrap maxLines={LINES_AT_MOST} />
      )}
    </div>
  )
}
