import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Breadcrumb,
  Button,
  EmptyState,
  ErrorState,
  Page,
  PageNotFound,
  SkeletonRow,
  SkeletonText,
} from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { useAtom, useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult, type Atom } from "effect/reactivity"
import { FileQuestion, PlugZap } from "lucide-react"
import { GitHubMessages } from "../../messages.ts"
import type { GitHubFailed } from "../../shared/model.ts"
import { PLUGIN_ID } from "../../shared/model.ts"
import { parseReference } from "../../shared/reference.ts"
import { newestOf, type ReadFailure, readFailureOf } from "../model/detail.ts"

/** How a page reads a pull request or an issue, and what it shows before it did, or when it cannot. */

/** The settings of the plugin, where GitHub is connected. */
export const SETTINGS_HREF = hrefOf(`/settings/plugins/${PLUGIN_ID}`)

/** What a page reads, for its words and the list it leads back to. */
export type Subject = "pullRequest" | "issue"

/** The list each kind of page leads back to. */
export const LIST_ROUTES: Readonly<Record<Subject, string>> = {
  pullRequest: `/p/${PLUGIN_ID}/pull-requests`,
  issue: `/p/${PLUGIN_ID}/issues`,
}

/**
 * What Daive holds of it, read again as its data sources read, or from GitHub at once with
 * `refresh`: the newest of the two reads, why the first read failed, why a Refresh failed.
 */
export const useRead = <A extends { readonly readAt: number }>(
  reference: string,
  heldAtom: Atom.Atom<AsyncResult.AsyncResult<A, unknown>>,
  freshAtom: Atom.AtomResultFn<
    {
      readonly payload: {
        readonly repository: string
        readonly number: number
        readonly fresh?: boolean
      }
    },
    A,
    GitHubFailed | { readonly _tag: string }
  >,
) => {
  const held = useAtomValue(heldAtom)
  const refreshHeld = useAtomRefresh(heldAtom)
  const [fresh, readFresh] = useAtom(freshAtom)
  const ask = parseReference(reference)
  const detail = newestOf(
    AsyncResult.isSuccess(held) ? held.value : null,
    AsyncResult.isSuccess(fresh) ? fresh.value : null,
  )
  const refresh = () => {
    if (ask !== null) readFresh({ payload: { ...ask, fresh: true } })
  }
  return {
    detail,
    /** The first read failed: why, while nothing is shown. */
    failure: detail === null && AsyncResult.isFailure(held) ? readFailureOf(held.cause) : null,
    /** A Refresh that failed while an earlier read is shown. */
    freshFailure: AsyncResult.isFailure(fresh) ? readFailureOf(fresh.cause) : null,
    refreshing: fresh.waiting,
    refresh,
    retry: () => {
      refreshHeld()
      refresh()
    },
  }
}

/** A Refresh that failed: the page still shows the last read. */
export const RefreshFailed = ({ failure }: { readonly failure: ReadFailure | null }) => {
  const t = useT(GitHubMessages)
  return failure === null ? null : (
    <Banner tone="waiting" variant="inline">
      {t("page.refreshFailed")} <TextView text={failure.message} />
    </Banner>
  )
}

/** While it is read for the first time. */
export const Reading = () => {
  const t = useT(GitHubMessages)
  return (
    <div className="flex flex-col gap-3" aria-busy>
      <span className="sr-only">{t("page.loading")}</span>
      <SkeletonText />
      <SkeletonRow />
      <SkeletonRow />
      <SkeletonRow />
    </div>
  )
}

/** Why it could not be read the first time: gone, GitHub not set up, or GitHub failing. */
export const NotRead = ({
  subject,
  reference,
  failure,
  onRetry,
}: {
  readonly subject: Subject
  readonly reference: string
  readonly failure: ReadFailure
  readonly onRetry: () => void
}) => {
  const t = useT(GitHubMessages)
  const text = useText()
  if (failure.reason === "missing") {
    return (
      <EmptyState
        icon={FileQuestion}
        title={t(`${subject}.notFound`)}
        description={t("page.notFound.body", { reference })}
      />
    )
  }
  if (failure.reason === "notConfigured") {
    return (
      <EmptyState
        icon={PlugZap}
        title={t("list.notConfigured.title")}
        description={t("list.notConfigured.body")}
        primary={
          <Button variant="primary" href={SETTINGS_HREF}>
            {t("list.notConfigured.action")}
          </Button>
        }
      />
    )
  }
  return (
    <ErrorState
      title={t("page.failed", { reference, reason: text(failure.message) })}
      onRetry={onRetry}
    />
  )
}

/** The page while nothing was read: its way back, then why or the wait. */
export const UnreadPage = ({
  subject,
  reference,
  failure,
  onRetry,
}: {
  readonly subject: Subject
  readonly reference: string
  readonly failure: ReadFailure | null
  readonly onRetry: () => void
}) => {
  const t = useT(GitHubMessages)
  const back = { label: t(`${subject}.back`), href: hrefOf(LIST_ROUTES[subject]) }
  if (failure?.reason === "missing") {
    return (
      <PageNotFound
        title={t(`${subject}.notFound`)}
        description={t("page.notFound.body", { reference })}
        icon={FileQuestion}
        breadcrumb={[back]}
        back={back}
      />
    )
  }
  return (
    <Page>
      <Breadcrumb steps={[back]} />
      {failure === null ? (
        <Reading />
      ) : (
        <NotRead subject={subject} reference={reference} failure={failure} onRetry={onRetry} />
      )}
    </Page>
  )
}

/** An address that names no pull request, or no issue. */
export const BadRoute = ({ subject }: { readonly subject: Subject }) => {
  const t = useT(GitHubMessages)
  const back = { label: t(`${subject}.back`), href: hrefOf(LIST_ROUTES[subject]) }
  return (
    <PageNotFound
      title={t(`${subject}.badRoute`)}
      description={t("page.badRoute.body")}
      icon={FileQuestion}
      breadcrumb={[back]}
      back={back}
    />
  )
}
