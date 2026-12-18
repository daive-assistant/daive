import type { AttentionItem, PermissionRequest } from "@daive/sdk/contracts"
import { requestKindOf } from "@daive/sdk/contracts"
import type { DeskKind } from "./afterAnswer.ts"

/**
 * What a line asks, to know whether it may open by itself after an answer: a request by its kind
 * (read in its session through `requestOf`), a run's wait, a go-ahead. Pure.
 */
export const deskKindOf = (
  item: AttentionItem | undefined,
  requestOf: (session: string, request: string) => PermissionRequest | undefined,
): DeskKind => {
  if (item === undefined) return "other"
  if (item.group === "approve") return "approval"
  const source = item.source
  if (source._tag === "Request") {
    const request = requestOf(source.session, source.request)
    return request === undefined ? "other" : requestKindOf(request)
  }
  if (source._tag === "Run" && source.wait !== null) {
    return source.wait.startsWith("confirm:") ? "confirm" : "wait"
  }
  return "other"
}
