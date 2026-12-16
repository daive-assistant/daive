import { Check, ExclamationMark } from "lucide-react"
import { useState } from "react"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { TINT_STRONG, tintOf } from "../primitives/tones.ts"

const SIZES = {
  sm: "size-4 text-[8px]",
  md: "size-5 text-[9px]",
  lg: "size-6 text-[10px]",
  xl: "size-8 text-small",
} as const

export interface AvatarProps {
  /** A person's name: its initials, and the color it always gets. */
  readonly name: string
  /** Their picture; the initials stay if it fails to load. */
  readonly src?: string | undefined
  readonly size?: keyof typeof SIZES | undefined
  /** Named on hover (default) or left to the text beside it. */
  readonly labelled?: boolean | undefined
  readonly className?: string | undefined
}

/** The initials of the first two words: "Ana Lopez" gives "AL". */
export const initialsOf = (name: string): string =>
  name
    .split(/[\s._-]+/)
    .filter((word) => word !== "")
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("")

/** A person, v0's: a round picture, or their initials on the color their name gets. */
export const Avatar = ({ name, src, size = "md", labelled = true, className }: AvatarProps) => {
  const [broken, setBroken] = useState(false)
  const picture = src !== undefined && src !== "" && !broken
  const look = cx(
    "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold select-none",
    SIZES[size],
    !picture && TINT_STRONG[tintOf(name)],
    className,
  )
  const face = picture ? (
    <img
      src={src}
      alt=""
      className="size-full object-cover"
      onError={() => setBroken(true)}
      onLoad={(event) => {
        // A 1×1 placeholder is no picture.
        if (event.currentTarget.naturalWidth <= 1) setBroken(true)
      }}
    />
  ) : (
    initialsOf(name)
  )
  return labelled ? (
    <span role="img" aria-label={name} title={name} className={look}>
      {face}
    </span>
  ) : (
    <span aria-hidden className={look}>
      {face}
    </span>
  )
}

export interface AvatarStackPerson {
  readonly name: string
  readonly src?: string | undefined
  /** Their verdict, as a mark on the corner: approved (green check), changes asked (amber). */
  readonly mark?: "approved" | "changes" | undefined
}

export interface AvatarStackProps {
  readonly people: ReadonlyArray<AvatarStackPerson>
  /** Above it, "+N". */
  readonly max?: number | undefined
  readonly size?: "sm" | "md" | undefined
  readonly className?: string | undefined
}

/**
 * People side by side, overlapping by 4 px, with their verdicts (v0's reviewers): the first on top,
 * so that each one's mark on its corner stays whole above the next, each ringed in the surface.
 */
export const AvatarStack = ({ people, max = 4, size = "md", className }: AvatarStackProps) => {
  const t = useT(ComponentsMessages)
  const shown = people.slice(0, max)
  const rest = people.length - shown.length
  return (
    <span className={cx("isolate flex items-center -space-x-1", className)}>
      {shown.map((person, index) => {
        const label =
          person.mark === "approved"
            ? t("approved", { name: person.name })
            : person.mark === "changes"
              ? t("requestedChanges", { name: person.name })
              : person.name
        return (
          <span
            key={person.name}
            role="img"
            aria-label={label}
            title={label}
            style={{ zIndex: shown.length - index }}
            className="relative inline-flex rounded-full ring-2 ring-raised"
          >
            <Avatar name={person.name} src={person.src} size={size} labelled={false} />
            {person.mark === undefined ? null : (
              <span
                aria-hidden
                className={cx(
                  "absolute -right-0.5 -bottom-0.5 flex size-2.5 items-center justify-center rounded-full ring-1 ring-raised",
                  person.mark === "approved" ? "bg-success-dot" : "bg-waiting-dot",
                )}
              >
                {person.mark === "approved" ? (
                  <Check className="size-2 text-on-danger [stroke-width:4]" />
                ) : (
                  <ExclamationMark className="size-2 text-on-waiting [stroke-width:4]" />
                )}
              </span>
            )}
          </span>
        )
      })}
      {rest <= 0 ? null : (
        <span
          role="img"
          aria-label={t("moreAvatars", { n: rest })}
          className={cx(
            "relative inline-flex items-center justify-center rounded-full bg-sunken font-semibold text-secondary ring-2 ring-raised",
            SIZES[size],
          )}
        >
          +{rest}
        </span>
      )}
    </span>
  )
}
