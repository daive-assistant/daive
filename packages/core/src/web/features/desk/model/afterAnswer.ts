/**
 * Where the desk goes after I answered a line: to the line after it in the order shown, opened
 * only when it is a permission or a question. A write, a plan or a secret never opens by itself:
 * it is read before it is answered. Pure.
 */

/** What a line asks, as the desk reads it to know whether it may open by itself. */
export type DeskKind =
  | "permission"
  | "question"
  | "plan"
  | "secret"
  | "confirm"
  | "wait"
  | "approval"
  | "other"

/** The kinds a line may open by itself with, after an answer. */
const OPENS_ALONE: ReadonlySet<DeskKind> = new Set(["permission", "question"])

/**
 * The line the cursor goes to once `answered` was answered (the next one of `order`, else the one
 * before, else none), and whether it opens.
 */
export const afterAnswer = (
  order: ReadonlyArray<string>,
  answered: string,
  kindOf: (id: string) => DeskKind,
): { readonly next: string | null; readonly open: boolean } => {
  const at = order.indexOf(answered)
  const next = at === -1 ? (order[0] ?? null) : (order[at + 1] ?? order[at - 1] ?? null)
  return { next, open: next !== null && OPENS_ALONE.has(kindOf(next)) }
}

/** Whether a line of this kind may open by itself: a permission or a question, never a write. */
export const opensAlone = (kind: DeskKind): boolean => OPENS_ALONE.has(kind)
