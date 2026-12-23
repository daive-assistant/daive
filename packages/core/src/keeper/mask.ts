/** Under it, a value is found by trying them all, and hiding it in an answer would tell it. */
export const SECRET_MIN_LENGTH = 8

export const MASK = "[secret]"

/** The ways a service may write a value back: as it is, in a JSON text, in an address, encoded. */
const formsOf = (value: string): ReadonlyArray<string> => {
  const base64 = Buffer.from(value, "utf8").toString("base64")
  return [
    value,
    JSON.stringify(value).slice(1, -1),
    encodeURIComponent(value),
    base64,
    base64.replace(/=+$/, ""),
    Buffer.from(value, "utf8").toString("base64url"),
  ]
}

/** What to look for in an answer, the longest first. */
export const needlesOf = (values: ReadonlyArray<string>): ReadonlyArray<string> =>
  [
    ...new Set(values.filter((value) => value.length >= SECRET_MIN_LENGTH).flatMap(formsOf)),
  ].toSorted((a, b) => b.length - a.length)

export const maskText = (text: string, needles: ReadonlyArray<string>): string =>
  needles.reduce((masked, needle) => masked.replaceAll(needle, MASK), text)

export const maskBytes = (bytes: Buffer, needles: ReadonlyArray<string>): Buffer =>
  needles.reduce<Buffer>((held, needle) => {
    const wanted = Buffer.from(needle, "utf8")
    let at = held.indexOf(wanted)
    if (at === -1) return held
    const parts: Array<Buffer> = []
    let from = 0
    while (at !== -1) {
      parts.push(held.subarray(from, at), Buffer.from(MASK, "utf8"))
      from = at + wanted.length
      at = held.indexOf(wanted, from)
    }
    parts.push(held.subarray(from))
    return Buffer.concat(parts)
  }, bytes)
