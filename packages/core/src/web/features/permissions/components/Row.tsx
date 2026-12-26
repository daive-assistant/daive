import { hrefOf } from "@daive/sdk/web"
import { Lock } from "lucide-react"
import type { ReactNode } from "react"

export interface RowProps {
  readonly title: ReactNode
  /** The page of what it names. */
  readonly route?: string | undefined
  /** After the title: a badge. */
  readonly mark?: ReactNode
  readonly description?: ReactNode
  /** On the right; under the text where the page is narrow. */
  readonly control?: ReactNode
  /** Under the whole row. */
  readonly children?: ReactNode
}

/** One line of a section: what acts, what it does, and on the right whether it asks me. */
export const Row = ({ title, route, mark, description, control, children }: RowProps) => (
  <li className="flex min-w-0 flex-col">
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {route === undefined ? (
            <span className="min-w-0 font-medium break-words text-primary">{title}</span>
          ) : (
            <a
              href={hrefOf(route)}
              className="min-w-0 rounded-sm font-medium break-words text-primary hover:underline focus-visible:outline-2 focus-visible:outline-focus"
            >
              {title}
            </a>
          )}
          {mark}
        </span>
        {description === undefined ? null : (
          <span className="min-w-0 text-small text-secondary">{description}</span>
        )}
      </div>
      {control === undefined ? null : (
        // What became of a change stands before the control; after it where the control is on its own line.
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 [&>[role=status]]:order-last @[720px]/settings:justify-end @[720px]/settings:[&>[role=status]]:order-first">
          {control}
        </div>
      )}
    </div>
    {children}
  </li>
)

/** What cannot be changed here: its value in words, with a lock. */
export const Locked = ({ children }: { readonly children: ReactNode }) => (
  <span className="inline-flex h-control-sm items-center gap-1.5 text-small text-secondary">
    <Lock aria-hidden className="size-3.5 shrink-0 text-tertiary" />
    {children}
  </span>
)
