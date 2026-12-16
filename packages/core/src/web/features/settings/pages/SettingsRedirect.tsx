import { pageField } from "@daive/sdk/contracts"
import { navigate, usePageContext } from "@daive/sdk/web"
import { useEffect } from "react"

/** `#/settings` shows its first tab, `#/settings/interface`. */
const SettingsRedirect = () => {
  usePageContext({ owner: "core", kind: "page", fields: { page: pageField.technical("settings") } })
  useEffect(() => navigate("/settings/interface", { replace: true }), [])
  return null
}

export default SettingsRedirect
