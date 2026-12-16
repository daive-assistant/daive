import { RotateCw } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { useFormatters, useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Banner } from "../overlay/Banner.tsx"
import { Button } from "../primitives/Button.tsx"
import { ErrorState } from "./EmptyState.tsx"

/**
 * Something read asynchronously, as a page shows it. The SDK's `loadableOf` turns an Effect
 * `AsyncResult` into one, so that components stay free of Effect.
 */
export type Loadable<A> =
  | { readonly _tag: "Loading" }
  | { readonly _tag: "Ready"; readonly value: A; readonly refreshing?: boolean | undefined }
  | {
      readonly _tag: "Failed"
      /** Why, already translated. */
      readonly error: ReactNode
      /** The last good reading, still worth showing. */
      readonly previous?: { readonly value: A; readonly at: number } | undefined
    }

export const Loadable = {
  loading: { _tag: "Loading" } as Loadable<never>,
  ready: <A,>(value: A, refreshing = false): Loadable<A> => ({ _tag: "Ready", value, refreshing }),
  failed: <A,>(
    error: ReactNode,
    previous?: { readonly value: A; readonly at: number },
  ): Loadable<A> =>
    previous === undefined ? { _tag: "Failed", error } : { _tag: "Failed", error, previous },
} as const

export interface AsyncContentProps<A> {
  readonly state: Loadable<A>
  /** What shows while it loads (after 150 ms: nothing before, so that fast reads never flash). */
  readonly skeleton: ReactNode
  readonly isEmpty?: ((value: A) => boolean) | undefined
  /** An `EmptyState`, when `isEmpty` says so. */
  readonly empty?: ReactNode
  /** What could not be read: "The sessions could not be read". */
  readonly errorTitle: ReactNode
  readonly onRetry?: (() => void) | undefined
  readonly children: (value: A) => ReactNode
}

const SKELETON_DELAY_MS = 150

/**
 * One pattern for every region read asynchronously: a skeleton while it loads, the
 * empty state, the content; a failure shows an error state, or, when an earlier reading exists,
 * that reading under a banner that says how old it is.
 */
export const AsyncContent = <A,>({
  state,
  skeleton,
  isEmpty,
  empty,
  errorTitle,
  onRetry,
  children,
}: AsyncContentProps<A>) => {
  const t = useT(ComponentsMessages)
  const f = useFormatters()
  const loading = state._tag === "Loading"
  const [skeletonShown, setSkeletonShown] = useState(false)
  useEffect(() => {
    if (!loading) {
      setSkeletonShown(false)
      return
    }
    const timer = setTimeout(() => setSkeletonShown(true), SKELETON_DELAY_MS)
    return () => clearTimeout(timer)
  }, [loading])

  const busy = loading || (state._tag === "Ready" && state.refreshing === true)
  const content = (value: A) =>
    isEmpty?.(value) === true && empty !== undefined ? empty : children(value)

  return (
    <div aria-busy={busy || undefined} className="flex min-w-0 flex-col gap-3">
      {state._tag === "Loading" ? (
        skeletonShown ? (
          skeleton
        ) : null
      ) : state._tag === "Ready" ? (
        content(state.value)
      ) : state.previous === undefined ? (
        <ErrorState title={errorTitle} message={state.error} onRetry={onRetry} />
      ) : (
        <>
          <Banner
            tone="danger"
            actions={
              onRetry === undefined ? undefined : (
                <Button size="sm" icon={RotateCw} onClick={onRetry}>
                  {t("retry")}
                </Button>
              )
            }
          >
            {errorTitle}
            {t("staleSuffix", { time: f.time(state.previous.at) })}
          </Banner>
          {content(state.previous.value)}
        </>
      )}
    </div>
  )
}
