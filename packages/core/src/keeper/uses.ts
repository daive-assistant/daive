import { addressOf } from "./origins.ts"

/** The methods a write may be declared with. */
const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"])

export interface DeclaredCall {
  readonly method: string
  readonly url: URL
}

/**
 * A write a script declares, `POST https://api.acme.com/deploys`. A part of the path may be `*`,
 * for one id and no more (`…/deploys/*\/cancel`); the origin is always written in full.
 */
export const declaredCallOf = (text: string): DeclaredCall | null => {
  const [method, address, ...rest] = text.trim().split(/\s+/)
  if (method === undefined || address === undefined || rest.length > 0) return null
  const url = addressOf(address)
  if (!WRITES.has(method) || url === null || url.search !== "" || url.hash !== "") return null
  return { method, url }
}

/** Whether `declared` is the request: its query is not looked at, as the declaration has none. */
const covers = (declared: DeclaredCall, method: string, url: URL): boolean => {
  if (declared.method !== method || declared.url.origin !== url.origin) return false
  const wanted = declared.url.pathname.split("/")
  const asked = url.pathname.split("/")
  return (
    wanted.length === asked.length &&
    wanted.every((part, index) => part === asked[index] || (part === "*" && asked[index] !== ""))
  )
}

export const isDeclared = (writes: ReadonlyArray<string>, method: string, url: URL): boolean =>
  writes.some((write) => {
    const declared = declaredCallOf(write)
    return declared !== null && covers(declared, method, url)
  })
