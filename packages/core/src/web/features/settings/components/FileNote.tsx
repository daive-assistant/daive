import { CopyButton, MiddleTruncate } from "@daive/sdk/ui"
import type { ReactNode } from "react"

/**
 * Where Daive keeps something, under a Settings tab ("My secrets are in
 * <home>/settings.json", with a copy button): the path in mono and copyable, an optional note under it.
 */
export const FileNote = ({
  label,
  path,
  note,
}: {
  readonly label: ReactNode
  readonly path: string
  readonly note?: ReactNode
}) => (
  <div className="flex flex-col gap-0.5">
    <p className="flex min-w-0 items-center gap-x-2 text-small text-secondary">
      <span className="shrink-0">{label}</span>
      {/* One line: a long folder loses its middle, never its file name. */}
      <MiddleTruncate text={path} segments={2} className="font-mono text-mono-sm text-primary" />
      <CopyButton value={path} />
    </p>
    {note === undefined ? null : <p className="text-small text-tertiary">{note}</p>}
  </div>
)
