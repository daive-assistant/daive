import { pageField } from "@daive/sdk/contracts"
import { navigate, usePageContext, usePath } from "@daive/sdk/web"
import { useEffect } from "react"

/**
 * What was a tab of Settings and is a page of its own now, at the same address without `/settings`:
 * a session Claude wrote a schema in keeps the old one.
 */
const MovedFromSettings = () => {
  const path = usePath()
  usePageContext({ owner: "core", kind: "page", fields: { page: pageField.technical("settings") } })
  useEffect(() => {
    if (path.startsWith("/settings/")) navigate(path.slice("/settings".length), { replace: true })
  }, [path])
  return null
}

export default MovedFromSettings
