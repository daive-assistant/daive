import { pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { ErrorState, PageNotFound, SkeletonHeader, SkeletonText } from "@daive/sdk/ui"
import { hrefOf, type PageProps, routeOf, usePageContext, usePath, useQuery } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useEffect } from "react"
import { sessionsAtom } from "../data/sessions.ts"
import { SessionsWebMessages } from "../messages.ts"
import { sessionTabOf } from "../model/sessionsModel.ts"
import { SessionView } from "./SessionView.tsx"

/**
 * `#/sessions/:id` and `#/sessions/:id/changes`: the page of a session, on
 * its Conversation or its Changes tab, as the route says (one page for both, `frame`); its states
 * while the sessions are read.
 */
const SessionPage = ({ params }: PageProps) => {
  const id = params.id ?? ""
  const t = useT(SessionsWebMessages)
  const sessions = useAtomValue(sessionsAtom)
  const tab = sessionTabOf(routeOf(usePath()))
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("session"),
      session: pageField.technical(id),
      tab: pageField.technical(tab),
    },
  })
  const request = useQuery().get("request")
  const session = AsyncResult.isSuccess(sessions)
    ? sessions.value.find((one) => one.id === id)
    : undefined
  useEffect(() => {
    if (session === undefined) document.title = `${t("title")} · Daive`
  }, [session, t])

  if (session !== undefined) {
    return <SessionView key={session.id} session={session} tab={tab} request={request} />
  }
  if (AsyncResult.isSuccess(sessions)) {
    return (
      <PageNotFound
        title={t("notHeldTitle")}
        description={t("notHeld")}
        breadcrumb={[{ label: t("title"), href: hrefOf("/sessions") }]}
        back={{ label: t("back"), href: hrefOf("/sessions") }}
      />
    )
  }
  return (
    <div className="flex h-full min-h-0 flex-col gap-6 px-5 pt-8 sm:px-8 lg:px-12 lg:pt-12">
      <SkeletonHeader />
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-hidden rounded-xl border border-default bg-raised p-6 shadow-xs">
        {AsyncResult.isFailure(sessions) ? (
          <ErrorState title={t("readFailed")} message={t("conversationFailed")} />
        ) : (
          <>
            <SkeletonText lines={3} />
            <SkeletonText lines={5} />
          </>
        )}
      </div>
    </div>
  )
}

export default SessionPage
