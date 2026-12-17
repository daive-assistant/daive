import { adoptAccessLink } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./App.tsx"
import "./index.css"

// Before the router reads the hash: the link the command printed holds the run's access token.
adoptAccessLink()

const root = document.getElementById("root")
if (root === null) throw new Error("#root is missing from index.html")

createRoot(root).render(
  <StrictMode>
    <RegistryProvider>
      <App />
    </RegistryProvider>
  </StrictMode>,
)
