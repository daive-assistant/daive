import { createContext, type ReactNode, useContext } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Tooltip } from "../overlay/Tooltip.tsx"
import type { ReferenceMatch } from "./markdownRules.ts"

/**
 * The Claude boundary in the display: Claude writes a marked value as a pseudonym,
 * `⟦email·7f3a2c⟧`, and Daive shows the real value in its place, marked so that the person sees
 * what Claude saw. The app gives how to find the pseudonyms of a text and what to draw for each;
 * every `Markdown` and `PseudonymText` below it uses that. Without it, a text shows as written.
 */
export type PseudonymFinder = (text: string) => ReadonlyArray<ReferenceMatch<ReactNode>>

const PseudonymsContext = createContext<PseudonymFinder | null>(null)

/** Gives `find` to every `Markdown` and `PseudonymText` below it. */
export const PseudonymsProvider = ({
  find,
  children,
}: {
  readonly find: PseudonymFinder
  readonly children: ReactNode
}) => <PseudonymsContext value={find}>{children}</PseudonymsContext>

/** How the pseudonyms of a text are found, `null` without a provider. */
export const usePseudonymFinder = (): PseudonymFinder | null => useContext(PseudonymsContext)

/** `text` cut at its pseudonyms, each drawn as the finder says. */
export const withPseudonyms = (find: PseudonymFinder | null, text: string): ReactNode => {
  if (find === null || !text.includes("⟦")) return text
  const matches = [...find(text)].sort((a, b) => a.start - b.start)
  if (matches.length === 0) return text
  const parts: Array<ReactNode> = []
  let at = 0
  matches.forEach((match, index) => {
    if (match.start < at) return
    if (match.start > at) parts.push(text.slice(at, match.start))
    parts.push(<span key={`p${index}`}>{match.chip}</span>)
    at = match.end
  })
  if (at < text.length) parts.push(text.slice(at))
  return parts
}

/** A plain text (a tool's input, a title) with the real values in place of its pseudonyms. */
export const PseudonymText = ({ text }: { readonly text: string }) => (
  <>{withPseudonyms(usePseudonymFinder(), text)}</>
)

export interface PseudonymValueProps {
  /** The pseudonym as Claude wrote it. */
  readonly pseudonym: string
  /** Its value, `null` while Daive does not know it (a conversation older than its map). */
  readonly value: string | null
}

/**
 * A pseudonym as Daive shows it: its value under a dotted line, "Claude saw ⟦email·7f3a2c⟧" on
 * hover; the pseudonym itself, "value unknown for now", when Daive does not know it.
 * Never told by color alone: the line and the tooltip say it.
 */
export const PseudonymValue = ({ pseudonym, value }: PseudonymValueProps) => {
  const t = useT(ComponentsMessages)
  return (
    <Tooltip content={value === null ? t("pseudonymUnknown") : t("pseudonymSeen", { pseudonym })}>
      <span
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the tooltip says what Claude saw, on focus too
        tabIndex={0}
        data-pseudonym={pseudonym}
        className={cx(
          "rounded-xs underline decoration-dotted decoration-1 underline-offset-[3px]",
          value === null ? "font-mono text-[0.9em] text-secondary" : "decoration-tertiary",
          focusRing,
        )}
      >
        {value ?? pseudonym}
      </span>
    </Tooltip>
  )
}
