/**
 * Rendering for the components' own tests (happy-dom): a root, `act`, and a few events. Not
 * exported: pages test their pure models, not components.
 */

import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import type { Language } from "../../i18n/index.ts"
import { CatalogRegistry } from "../../i18n/index.ts"
import { I18nProvider } from "../../i18n/react.tsx"
import { componentsCatalogs } from "../catalogs.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

export interface Rendered {
  readonly container: HTMLElement
  readonly rerender: (ui: ReactNode) => Promise<void>
  readonly unmount: () => Promise<void>
}

const mounted = new Set<Root>()

const registry = new CatalogRegistry()
for (const catalog of componentsCatalogs) registry.register(catalog)

export const render = async (ui: ReactNode, language: Language = "en"): Promise<Rendered> => {
  document.documentElement.lang = language
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  mounted.add(root)
  const wrap = (children: ReactNode) => (
    <I18nProvider language={language} registry={registry}>
      {children}
    </I18nProvider>
  )
  await act(async () => root.render(wrap(ui)))
  return {
    container,
    rerender: async (next) => {
      await act(async () => root.render(wrap(next)))
    },
    unmount: async () => {
      await act(async () => root.unmount())
      mounted.delete(root)
      container.remove()
    },
  }
}

/** Unmounts what is left, and empties the body (portals included). */
export const cleanup = async (): Promise<void> => {
  for (const root of mounted) await act(async () => root.unmount())
  mounted.clear()
  document.body.innerHTML = ""
}

export const click = async (element: Element | null): Promise<void> => {
  if (element === null) throw new Error("Nothing to click")
  await act(async () => {
    element.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }))
    element.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
    element.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0 }))
    element.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }))
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }))
  })
}

export const key = async (
  element: Element | null,
  name: string,
  init: KeyboardEventInit = {},
): Promise<void> => {
  if (element === null) throw new Error("Nothing to type on")
  await act(async () => {
    element.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, ...init }))
  })
}

/** Elements by role and accessible text, enough for these tests. */
export const byText = (root: ParentNode, selector: string, text: string): HTMLElement | null =>
  [...root.querySelectorAll<HTMLElement>(selector)].find(
    (element) =>
      element.textContent?.includes(text) === true ||
      element.getAttribute("aria-label")?.includes(text) === true,
  ) ?? null

/** Types `text` into an input as a person would leave it: its value set, then `input` fired. */
export const typeInto = async (element: Element | null, text: string): Promise<void> => {
  if (!(element instanceof HTMLInputElement)) throw new Error("Nothing to type into")
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
  await act(async () => {
    setValue?.call(element, text)
    element.dispatchEvent(new Event("input", { bubbles: true }))
  })
}
