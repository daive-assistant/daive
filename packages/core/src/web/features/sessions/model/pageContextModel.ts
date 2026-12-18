import { type PageContextPart, pageField, type Session } from "@daive/sdk/contracts"
import { requestKindOf } from "./requests.ts"
import { baseNameOf, TARGET_SIDE } from "./sideModel.ts"
import type { Turn } from "./turnsModel.ts"

/**
 * The side beside the conversation, as the page context says it: a plugin's side (it shows the
 * session's folder) first, else the target the session works on that is drawn there; `null` when
 * nothing is.
 */
export const contextSideOf = (
  plugin: { readonly id: string } | null,
  target: { readonly ref: { readonly kind: string; readonly id: string } } | null,
  folder: string,
):
  | { readonly id: string; readonly folder: string }
  | { readonly kind: string; readonly reference: string }
  | null =>
  plugin !== null
    ? { id: plugin.id, folder }
    : target === null
      ? null
      : { kind: target.ref.kind, reference: target.ref.id }

/**
 * What a session's view shows, as a part of the page context: its state, its current turn, the
 * request that waits for me (its kind and its tool; what Claude asks is written text). Pure.
 */
export const sessionPartOf = (
  session: Session,
  turns: ReadonlyArray<Pick<Turn, "number" | "firstLine">>,
  /**
   * What is split beside the conversation, when something is: a plugin's side (its id and the
   * folder it shows), or a target the session works on (its kind and its reference).
   */
  side:
    | { readonly id: string; readonly folder: string }
    | { readonly kind: string; readonly reference: string }
    | null = null,
): PageContextPart => {
  const current = turns.at(-1)
  const [waiting] = session.pending
  return {
    owner: "core",
    kind: "session",
    fields: {
      session: pageField.technical(session.id),
      title: pageField.written(session.title),
      status: pageField.technical(session.status),
      live: pageField.technical(session.live),
      permissionMode: pageField.technical(session.permissionMode),
      turns: pageField.technical(turns.length),
      currentTurn: pageField.technical(current?.number ?? null),
      currentTurnMessage: pageField.written(current?.firstLine ?? null),
      pending: pageField.technical(session.pending.length),
      waitingFor: pageField.technical(waiting === undefined ? null : requestKindOf(waiting)),
      waitingTool: pageField.technical(waiting?.tool ?? null),
      waitingTitle: pageField.written(waiting?.title ?? null),
      queued: pageField.technical(session.queued.length),
      workspace: pageField.technical(session.workspace),
      branch: pageField.reference(session.worktree?.branch ?? null),
      side: pageField.technical(
        side === null ? null : "id" in side ? side.id : `${TARGET_SIDE}${side.kind}`,
      ),
      sideFolder: pageField.reference(
        side !== null && "folder" in side ? baseNameOf(side.folder) : null,
      ),
      sideTarget: pageField.reference(side !== null && "reference" in side ? side.reference : null),
    },
  }
}
