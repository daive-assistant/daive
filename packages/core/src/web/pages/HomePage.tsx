import { navigate } from "@daive/sdk/web"
import { useEffect } from "react"
import { PageLoading } from "../shell/PageFrame.tsx"

/** The home has nothing of its own yet: it shows the plugins of the project. */
const HomePage = () => {
  useEffect(() => navigate("/plugins", { replace: true }), [])
  return <PageLoading />
}

export default HomePage
