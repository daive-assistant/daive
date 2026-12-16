import { createContext, useContext, useLayoutEffect, useRef } from "react"

/**
 * How a component of the design system describes itself in the page context (GLOSSARY: what the
 * page shows, described by the views and components on it). The registry and the schema are the
 * app's (`@daive/sdk/web`'s `usePageContext`, `@daive/contracts`' `PageContext`):
 * this package knows neither, so it describes through a port the app gives
 * (`PageContextPort`), and describes nothing without one (the gallery, a test).
 *
 * The classes mirror the contracts' `Sensitivity`; the SDK checks at compile time that both stay
 * the same.
 */
export type DescribedSensitivity = "secret" | "personal" | "written" | "reference" | "technical"

export type DescribedValue = string | number | boolean | null | ReadonlyArray<string>

export interface DescribedField {
  readonly value: DescribedValue
  readonly sensitivity: DescribedSensitivity
}

/** A part of the page context: its owner (`core` or a plugin's id), what it is, its fields. */
export interface DescribedPart {
  readonly owner: string
  readonly kind: string
  readonly fields: Readonly<Record<string, DescribedField>>
}

/** Where parts go: each mounted describer holds one entry, read on demand. */
export interface PartRegistry {
  /** Adds a part read through `read` (called when the context is read); `null`: nothing now. */
  readonly add: (read: () => DescribedPart | null) => {
    /** The part changed: whoever follows the context live reads it again. */
    readonly changed: () => void
    readonly remove: () => void
  }
}

/** The registry the app gives the design system's components, `null` for none. */
export const PageContextPort = createContext<PartRegistry | null>(null)

/**
 * Describes `part` in `registry` while the calling component is mounted; `null` describes nothing
 * for now. `read`, when given, is called instead at the moment the context is read (a title only
 * the DOM knows). The SDK's `usePageContext` is this, on the app's registry.
 */
export const useDescribedPart = (
  registry: PartRegistry | null,
  part: DescribedPart | null,
  read?: () => DescribedPart | null,
) => {
  const latest = useRef<{
    readonly part: DescribedPart | null
    readonly read: (() => DescribedPart | null) | undefined
  }>({ part, read })
  const handle = useRef<ReturnType<PartRegistry["add"]> | null>(null)
  const serialized = JSON.stringify(part)
  // Before the parent's effects: the page's own part is there as soon as it shows.
  useLayoutEffect(() => {
    if (registry === null) return
    const added = registry.add(() => {
      const { part: now, read: reader } = latest.current
      return reader === undefined ? now : reader()
    })
    handle.current = added
    return () => {
      handle.current = null
      added.remove()
    }
  }, [registry])
  // A reader is called on demand only: a new one each render changes nothing to follow.
  useLayoutEffect(() => {
    latest.current = { part: latest.current.part, read }
  })
  useLayoutEffect(() => {
    latest.current = {
      part: JSON.parse(serialized) as DescribedPart | null,
      read: latest.current.read,
    }
    handle.current?.changed()
  }, [serialized])
}

/** Describes `part` through the port the app gives: what the design system's components call. */
export const useDescribe = (part: DescribedPart | null, read?: () => DescribedPart | null) =>
  useDescribedPart(useContext(PageContextPort), part, read)
