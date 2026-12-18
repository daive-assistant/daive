import { pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  DocumentTitleContext,
  ErrorState,
  PageNotFound,
  SkeletonHeader,
  SkeletonText,
} from "@daive/sdk/ui"
import { hrefOf, type PageProps, routeOf, usePageContext, usePath, useQuery } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { useContext, useEffect } from "react"
import { sessionAtom, sessionsFailedAtom } from "../data/sessions.ts"
import { SessionsWebMessages } from "../messages.ts"
import { sessionTabOf } from "../model/sessionsModel.ts"
import { SessionView } from "./SessionView.tsx"

/** `?at=<seq>`: an entry of the conversation; `null` when it names none. */
const atOf = (value: string | null): number | null => {
  if (value === null || !/^\d+$/.test(value)) return null
  return Number(value)
}

/**
 * `#/sessions/:id` and `#/sessions/:id/changes`: the page of a session, on
 * its Conversation or its Changes tab, as the route says (one page for both, `frame`); its states
 * while the sessions are read.
 */
const SessionPage = ({ params }: PageProps) => {
  const id = params.id ?? ""
  const t = useT(SessionsWebMessages)
  // This session alone: the page is not drawn again when another one moves.
  const session = useAtomValue(sessionAtom(id))
  const failed = useAtomValue(sessionsFailedAtom)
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
  const query = useQuery()
  const request = query.get("request")
  const at = atOf(query.get("at"))
  const task = query.get("task")
  const known = session != null
  // The title as the frame formats it (what waits for me, and the name of the app).
  const format = useContext(DocumentTitleContext)
  useEffect(() => {
    if (!known) document.title = format(t("title"))
  }, [known, t, format])

  if (session != null) {
    return (
      <SessionView
        key={session.id}
        session={session}
        tab={tab}
        request={request}
        at={at}
        task={task}
      />
    )
  }
  if (session === null) {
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
        {failed ? (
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
