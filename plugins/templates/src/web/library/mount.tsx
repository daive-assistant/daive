import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { Component, type ComponentType, type ReactNode, StrictMode, useEffect } from "react"
import {
  bootOf,
  type FormError,
  formErrorOf,
  messageOf,
  type Show,
  showOf,
  type Told,
  type Values,
} from "./show.ts"

/**
 * What a view gets: the inputs of its `template.json`, its data, how a form ends, and, on a page
 * that only shows, how to have its data read again.
 */
export interface TemplateProps {
  readonly inputs: Values
  readonly data: Values
  readonly onSuccess: (outputs?: Values) => void
  readonly onError: (error: string | FormError) => void
  readonly refresh?: Refresh
  readonly refreshing?: boolean
  readonly refreshedAt?: number | null
  readonly refreshError?: string | null
}

type Refresh = (options?: { readonly force?: boolean }) => void

const reasonOf = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error)

/** A view that throws says so in its place, and to the page, until what it shows changes. */
class Boundary extends Component<
  { readonly children: ReactNode; readonly tell: (told: Told) => void },
  { readonly reason: string | null }
> {
  override state = { reason: null as string | null }
  static getDerivedStateFromError(error: unknown) {
    return { reason: reasonOf(error) }
  }
  override componentDidCatch(error: unknown) {
    this.props.tell({ type: "failed", message: reasonOf(error) })
  }
  override render() {
    if (this.state.reason === null) return this.props.children
    return (
      <div role="alert" className="m-4 rounded-xl border border-danger-line bg-danger-soft p-4">
        <p className="text-heading text-danger">This view failed.</p>
        <p className="mt-1 font-mono text-mono text-danger [overflow-wrap:anywhere]">
          {this.state.reason}
        </p>
      </div>
    )
  }
}

const Shown = ({
  View,
  show,
  tell,
  refresh,
}: {
  readonly View: ComponentType<TemplateProps>
  readonly show: Show
  readonly tell: (told: Told) => void
  readonly refresh: Refresh
}) => {
  // It shows: whatever was told of what it showed before no longer holds.
  useEffect(() => tell({ type: "failed", message: null }), [tell, show])
  return (
    <View
      inputs={show.inputs}
      data={show.data}
      onSuccess={(outputs) => tell({ type: "success", outputs: outputs ?? {} })}
      onError={(error) => tell({ type: "error", error: formErrorOf(error) })}
      {...(show.refresh === null
        ? {}
        : {
            refresh,
            refreshing: show.refresh.refreshing,
            refreshedAt: show.refresh.at,
            refreshError: show.refresh.error,
          })}
    />
  )
}

/** What a page without a network needs none of: a policy does not hold them in every browser. */
const LEFT_OUT = ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "WebTransport"]

/** The least height of the frame while something is open over the view, px: a dialog, a list. */
const OVERLAY_HEIGHT = 480
/** What opens over the view, drawn in the body beside it; a hint is not one. */
const OVERLAYS = '[role="dialog"], [role="listbox"], [role="menu"]'

/** A frame without origin may not write the clipboard the new way: a click still can, the old way. */
const copyText = async (text: string): Promise<void> => {
  const box = document.createElement("textarea")
  box.value = text
  box.style.position = "fixed"
  box.style.opacity = "0"
  const focused = document.activeElement
  // In what is open rather than under it: a dialog keeps the focus in itself.
  const place = focused?.closest('[role="dialog"]') ?? document.body
  place.append(box)
  box.select()
  const copied = document.execCommand("copy")
  box.remove()
  if (focused instanceof HTMLElement) focused.focus({ preventScroll: true })
  if (!copied) throw new Error("The browser did not copy")
}

/**
 * Draws the view `View` in the frame's `#root`: once, from what an exported file holds, or each
 * time the page of Daive says what to show. Called by the compiled entry, never by a template.
 */
export const mountTemplate = (
  createRoot: (element: Element) => { readonly render: (node: ReactNode) => void },
  View: ComponentType<TemplateProps>,
): void => {
  for (const name of LEFT_OUT) Reflect.deleteProperty(window, name)
  const element = document.getElementById("root")
  if (element === null) return
  Object.defineProperty(navigator, "clipboard", { value: { writeText: copyText } })
  document.body.className = "bg-raised font-sans text-body text-primary antialiased"
  const held = document.getElementById("daive-boot")
  const boot = held === null ? null : bootOf(held.textContent)
  // The page is two windows up: the frame between holds the policy, and runs nothing.
  const page = window.parent.parent
  const tell = (told: Told) => {
    if (boot === null) page.postMessage(messageOf(told), "*")
  }
  const root = createRoot(element)
  // The words the SDK's components say by themselves come with each: none is looked up by name.
  const registry = new CatalogRegistry()
  /** Whether it threw: only then does the next thing to show start the view over. */
  let failed = false
  let life = 0
  const said = (told: Told) => {
    if (told.type === "failed") failed = told.message !== null
    tell(told)
  }
  // The same function whatever is shown: a view's timer that depends on it is not started over.
  const refresh: Refresh = (options) => said({ type: "refresh", force: options?.force === true })
  const show = (next: Show) => {
    const dark =
      next.theme === "auto"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
        : next.theme === "dark"
    document.documentElement.dataset.theme = dark ? "dark" : "light"
    document.documentElement.style.colorScheme = dark ? "dark" : "light"
    if (failed) life += 1
    root.render(
      <StrictMode>
        <I18nProvider language="en" registry={registry}>
          <Boundary key={life} tell={said}>
            <Shown View={View} show={next} tell={said} refresh={refresh} />
          </Boundary>
        </I18nProvider>
      </StrictMode>,
    )
  }
  // A link goes nowhere from here: the frame is kept from leaving, which would show an error.
  document.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null
    if (link !== null && !(link.getAttribute("href") ?? "").startsWith("#")) event.preventDefault()
  })
  if (boot !== null) {
    show(boot)
    return
  }
  let last = ""
  window.addEventListener("message", (event) => {
    if (event.source !== page) return
    const next = showOf(event.data)
    if (next === null) return
    // The same again (a theme told twice) changes nothing the view holds.
    const key = JSON.stringify(next)
    if (key === last) return
    last = key
    show(next)
  })
  window.addEventListener("error", (event) =>
    tell({ type: "failed", message: reasonOf(event.error ?? event.message) }),
  )
  window.addEventListener("unhandledrejection", (event) =>
    tell({ type: "failed", message: reasonOf(event.reason) }),
  )
  let told = -1
  const measure = () => {
    const open = [...document.body.children].some(
      (one) => one !== element && (one.matches(OVERLAYS) || one.querySelector(OVERLAYS) !== null),
    )
    const height = Math.max(element.getBoundingClientRect().height, open ? OVERLAY_HEIGHT : 0)
    if (height === told) return
    told = height
    tell({ type: "height", height })
  }
  new ResizeObserver(measure).observe(element)
  new MutationObserver(measure).observe(document.body, { childList: true })
  tell({ type: "ready" })
}
