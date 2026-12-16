import type { NoticeKind, NoticeKindInfo } from "@daive/sdk/contracts"

/** A kind's local name: lower camel case, or dotted lower camel case parts (`session.waiting`). */
const KIND_NAME = /^[a-z][A-Za-z0-9]*(?:\.[a-z][A-Za-z0-9]*)*$/

/**
 * Why `owner` cannot declare `kinds` beside those `held`, or `null`: it declared already, a name is
 * not one, or a name comes twice. A bug of the owner, which fails its load.
 */
export const declarationProblem = (
  held: ReadonlyArray<NoticeKindInfo>,
  owner: string,
  kinds: ReadonlyArray<NoticeKind>,
): string | null => {
  if (held.some((info) => info.source === owner)) {
    return `${owner} declares its notice kinds twice.`
  }
  const seen = new Set<string>()
  for (const { kind } of kinds) {
    if (!KIND_NAME.test(kind)) {
      return `The notice kind "${kind}" of ${owner} has no valid name: lower camel case, dotted parts allowed.`
    }
    if (seen.has(kind)) return `${owner} declares the notice kind "${kind}" twice.`
    seen.add(kind)
  }
  return null
}
