/** How a request names a secret in one of its headers: `Bearer {{ACME_TOKEN}}`. */
const PLACEHOLDER = /\{\{\s*([A-Za-z][A-Za-z0-9_-]{0,63})\s*\}\}/g

/** The secrets `text` names, once each. */
export const namesIn = (text: string): ReadonlyArray<string> => [
  ...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? "")),
]

export const namesInHeaders = (
  headers: Readonly<Record<string, string>>,
): ReadonlyArray<string> => [...new Set(Object.values(headers).flatMap(namesIn))]

const BASIC = /^Basic\s+(?=.*\{\{)(.+)$/i

/**
 * `text` with each secret in its place. `Basic me:{{TOKEN}}` is written in clear and encoded here,
 * as whoever writes it cannot encode a value they do not have.
 */
export const fill = (text: string, valueFor: (name: string) => string): string => {
  const put = (part: string) => part.replaceAll(PLACEHOLDER, (_, name: string) => valueFor(name))
  const basic = BASIC.exec(text)?.[1]
  return basic === undefined
    ? put(text)
    : `Basic ${Buffer.from(put(basic), "utf8").toString("base64")}`
}
