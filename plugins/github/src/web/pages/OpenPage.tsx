import { pageField } from "@daive/sdk/contracts"
import { navigate, type PageProps, usePageContext } from "@daive/sdk/web"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useEffect } from "react"
import { PLUGIN_ID } from "../../shared/model.ts"
import { parseRouteParam, type Reference, referenceOf, routeOf } from "../../shared/reference.ts"
import { BadRoute, UnreadPage } from "../components/Read.tsx"
import { foundAtom } from "../data/detail.ts"
import { readFailureOf } from "../model/detail.ts"

/** Asks what the reference is, then goes to its page. */
const Opening = ({ subject }: { readonly subject: Reference }) => {
  const reference = referenceOf(subject)
  const found = useAtomValue(foundAtom(reference))
  const retry = useAtomRefresh(foundAtom(reference))
  const { repository, number } = subject
  const kind = AsyncResult.isSuccess(found) ? found.value.kind : null
  useEffect(() => {
    if (kind !== null) navigate(routeOf({ repository, number, kind }), { replace: true })
  }, [kind, repository, number])
  return (
    <UnreadPage
      subject="pullRequest"
      reference={reference}
      failure={AsyncResult.isFailure(found) ? readFailureOf(found.cause) : null}
      onRetry={retry}
    />
  )
}

/**
 * `/p/github/open/<owner>/<repo>/<n>`: a reference (`acme/api#42`) does not say whether it is a
 * pull request or an issue; this address asks GitHub and leads to the page of the one it is.
 */
export const OpenPage = ({ params }: PageProps) => {
  const route = parseRouteParam(params["*"] ?? "")
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("open") },
  })
  return route === null ? <BadRoute subject="pullRequest" /> : <Opening subject={route.ref} />
}
