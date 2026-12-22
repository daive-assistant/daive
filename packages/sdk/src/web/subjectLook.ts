import { useAtomValue } from "@effect/atom-react"
import { MessagesSquare, Zap } from "lucide-react"
import { useCallback } from "react"
import {
  type ButtonLook,
  launchableIn,
  SESSION_ACTION_KIND,
  type Subject,
} from "../contracts/index.ts"
import {
  actionIconEntry,
  BUTTON_COLOR_TINT,
  buttonColorEntry,
  type LucideIcon,
  type Tint,
} from "../ui/index.ts"
import { catalogValueAtom } from "./catalog.ts"
import type { ActionLook } from "./plugin.ts"
import { type Contributed, useActionLooks } from "./slots.tsx"

/** How an action, or a kind of action, looks: its icon and its tint. */
export interface SubjectLook {
  readonly icon: LucideIcon
  readonly tint: Tint
}

type ActionLooks = ReadonlyMap<string, Contributed<ActionLook>>

/** The core's own session kind, in the one accent: its icon tells it apart, not a second color. */
const SESSION_LOOK: SubjectLook = { icon: MessagesSquare, tint: "violet" }

/** The look of a kind of action: the one its plugin gives (`actionLooks`), a violet bolt without. */
const kindLookOf = (looks: ActionLooks, kind: string): SubjectLook => {
  if (kind === SESSION_ACTION_KIND) return SESSION_LOOK
  const look = looks.get(kind)?.value
  return { icon: look?.icon ?? Zap, tint: look?.tint ?? "violet" }
}

/**
 * The look of an action, the one place that decides it: the icon and the color the person picked
 * for it (`ButtonLook`), each on its own, else its kind's. A name this version does not know is no
 * pick: the kind's look stands in, never ▶, which says "launch" on a button and nothing in a list.
 */
export const subjectLookOf = (
  looks: ActionLooks,
  { subject, button }: { readonly subject: Subject; readonly button?: ButtonLook | undefined },
): SubjectLook => {
  const kind = kindLookOf(looks, subject.kind)
  const color = buttonColorEntry(button?.color)
  return {
    icon: actionIconEntry(button?.icon)?.icon ?? kind.icon,
    tint: color === null ? kind.tint : BUTTON_COLOR_TINT[color.name],
  }
}

/** The look of a kind of action, for what lists kinds (a filter, a choice of kind). */
export const useKindLook = (): ((kind: string) => SubjectLook) => {
  const looks = useActionLooks()
  return useCallback((kind: string) => kindLookOf(looks, kind), [looks])
}

/**
 * The look of an action by its subject, as the catalog holds it now: its kind's while the catalog
 * is read, and for one that is gone (the past runs of an agent I deleted).
 */
export const useSubjectLook = (): ((subject: Subject) => SubjectLook) => {
  const looks = useActionLooks()
  const catalog = useAtomValue(catalogValueAtom)
  return useCallback(
    (subject: Subject) =>
      subjectLookOf(looks, (catalog && launchableIn(catalog, subject)) ?? { subject }),
    [looks, catalog],
  )
}
