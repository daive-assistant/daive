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

/** What a view gets: the inputs of its `template.json`, its data, and how a form ends. */
export interface TemplateProps {
  readonly inputs: Values
  readonly data: Values
  readonly onSuccess: (outputs?: Values) => void
  readonly onError: (error: string | FormError) => void
}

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
}: {
  readonly View: ComponentType<TemplateProps>
  readonly show: Show
  readonly tell: (told: Told) => void
}) => {
  // It shows: whatever was told of what it showed before no longer holds.
  useEffect(() => tell({ type: "failed", message: null }), [tell, show])
  return (
    <View
      inputs={show.inputs}
      data={show.data}
      onSuccess={(outputs) => tell({ type: "success", outputs: outputs ?? {} })}
      onError={(error) => tell({ type: "error", error: formErrorOf(error) })}
    />
  )
}

/** What a page without a network needs none of: a policy does not hold them in every browser. */
const LEFT_OUT = ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "WebTransport"]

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
  document.body.className = "bg-raised font-sans text-body text-primary antialiased"
  const held = document.getElementById("daive-boot")
  const boot = held === null ? null : bootOf(held.textContent)
  // The page is two windows up: the frame between holds the policy, and runs nothing.
  const page = window.parent.parent
  const tell = (told: Told) => {
    if (boot === null) page.postMessage(messageOf(told), "*")
  }
  const root = createRoot(element)
  /** Whether it threw: only then does the next thing to show start the view over. */
  let failed = false
  let life = 0
  const said = (told: Told) => {
    if (told.type === "failed") failed = told.message !== null
    tell(told)
  }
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
        <Boundary key={life} tell={said}>
          <Shown View={View} show={next} tell={said} />
        </Boundary>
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
  new ResizeObserver(() =>
    tell({ type: "height", height: element.getBoundingClientRect().height }),
  ).observe(element)
  tell({ type: "ready" })
}
