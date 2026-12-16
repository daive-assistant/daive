import { useT } from "@daive/sdk/i18n/react"
import { Button, ErrorState } from "@daive/sdk/ui"
import { Component, type ErrorInfo, type ReactNode } from "react"
import { ShellMessages } from "../messages.ts"

const Crashed = ({ detail }: { readonly detail: string }) => {
  const t = useT(ShellMessages)
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 p-6">
      <ErrorState
        size="page"
        title={t("crashed")}
        message={t("crashedHelp")}
        detail={detail}
        secondary={
          <Button variant="primary" onClick={() => window.location.reload()}>
            {t("reload")}
          </Button>
        }
      />
    </main>
  )
}

/**
 * The root's boundary: a crash of the core's code says so, and goes to the console, instead of a
 * blank page. A page's crash stays in its frame (`PageFrame`), a plugin's in its `PluginBoundary`.
 */
export class CrashBoundary extends Component<
  { readonly children: ReactNode },
  { readonly error: string | null }
> {
  override state = { error: null }

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) }
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  override render() {
    return this.state.error === null ? this.props.children : <Crashed detail={this.state.error} />
  }
}
