import { type ReactNode, useMemo } from "react"
import { type Part, partsOf } from "../model/mrkdwn.ts"

/** Whom and what the messages name, by id. */
export interface Names {
  readonly me: string | null
  readonly people: Readonly<Record<string, string>>
  readonly channels: Readonly<Record<string, { readonly name: string }>>
}

const drawn = (parts: ReadonlyArray<Part>, names: Names): ReactNode =>
  // A message is read whole each time: the place of a part is its key.
  parts.map((part, index) => <One key={index} part={part} names={names} />)

const One = ({ part, names }: { readonly part: Part; readonly names: Names }): ReactNode => {
  switch (part._tag) {
    case "Text":
      return part.text
    case "Bold":
      return <strong className="font-semibold">{drawn(part.parts, names)}</strong>
    case "Code":
      return part.block ? (
        <code className="my-1 block overflow-x-auto rounded-md bg-sunken px-2.5 py-1.5 font-mono text-small whitespace-pre">
          {part.text}
        </code>
      ) : (
        <code className="rounded-sm bg-sunken px-1 py-px font-mono text-[0.85em]">{part.text}</code>
      )
    case "Link":
      return (
        <a
          href={part.href}
          title={part.href}
          target="_blank"
          rel="noreferrer noopener"
          className="rounded-sm break-words text-link underline decoration-link-line decoration-1 underline-offset-3 hover:decoration-link-line-hover"
        >
          {part.address === null ? null : (
            // First and in one piece: a folded message is cut after it, never through it.
            <>
              <bdi className="inline-block max-w-full break-all text-small text-secondary">
                {part.address}
              </bdi>
              {" · "}
            </>
          )}
          <bdi>{part.text}</bdi>
        </a>
      )
    case "Person":
      return (
        <span
          data-me={part.id === names.me ? "" : undefined}
          className="rounded-sm px-0.5 text-accent data-me:bg-waiting-soft data-me:font-medium data-me:text-waiting"
        >
          @<bdi>{names.people[part.id] ?? part.id}</bdi>
        </span>
      )
    case "Channel":
      return (
        <span className="text-accent">
          #<bdi>{names.channels[part.id]?.name ?? part.label ?? part.id}</bdi>
        </span>
      )
  }
}

/** The words of a message: its parts as React draws them, never HTML. */
export const Mrkdwn = ({ text, names }: { readonly text: string; readonly names: Names }) => {
  const parts = useMemo(() => partsOf(text), [text])
  return drawn(parts, names)
}
