const DECLARED = /^(POST|PUT|PATCH|DELETE)\s+(\S+)$/

/**
 * A write a script declares by its method and address, `POST https://api.acme.com/deploys`, or
 * `null` when `text` is not one: the address is whole, without a query, and one part of its path
 * may be `*`. The keeper reads it the same way (`declaredCallOf`), and alone decides.
 */
export const secretWriteOf = (
  text: string,
): { readonly method: string; readonly address: string } | null => {
  const [, method, address] = DECLARED.exec(text.trim()) ?? []
  if (method === undefined || address === undefined || !URL.canParse(address)) return null
  const url = new URL(address)
  if (!["https:", "http:"].includes(url.protocol)) return null
  if (url.search !== "" || url.hash !== "" || url.username !== "" || url.password !== "")
    return null
  return { method, address }
}

/** Whether `text` is written as one, right or wrong: it is no function's name. */
export const looksLikeSecretWrite = (text: string): boolean => /[\s/]/.test(text.trim())
