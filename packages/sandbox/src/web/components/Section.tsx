import { type ReactNode, useId } from "react"

/** A part of a tab: its title, a line of help under it, then what it holds. */
export const Section = ({
  title,
  help,
  children,
}: {
  readonly title: string
  readonly help?: string
  readonly children: ReactNode
}) => {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <div>
        <h3 id={id} className="font-semibold text-primary text-small">
          {title}
        </h3>
        {help === undefined ? null : <p className="text-secondary text-small">{help}</p>}
      </div>
      {children}
    </section>
  )
}
