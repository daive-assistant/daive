import type { Value } from "@daive/sdk/contracts"

/**
 * What the functions of the code I write check before a write leaves (pure): labels, logins and
 * teams as what they are. A problem names what it is about; the function says it in its words.
 */

/** GitHub's longest label. */
const MAX_LABEL = 50

const texts = (value: Value): ReadonlyArray<string> =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []

/** The names of an input, each once and in order, or the first that is not one. */
export type NamesInput =
  | { readonly _tag: "Names"; readonly names: ReadonlyArray<string> }
  | { readonly _tag: "Empty" }
  | { readonly _tag: "Invalid"; readonly name: string }

const namesOf = (value: Value, read: (raw: string) => string | null): NamesInput => {
  const names: Array<string> = []
  for (const raw of texts(value)) {
    const name = read(raw.trim())
    if (name === null) return { _tag: "Invalid", name: raw }
    if (!names.some((one) => one.toLowerCase() === name.toLowerCase())) names.push(name)
  }
  return names.length === 0 ? { _tag: "Empty" } : { _tag: "Names", names }
}

/** The labels `value` names. */
export const labelsInputOf = (value: Value): NamesInput =>
  namesOf(value, (label) =>
    label === "" || label.length > MAX_LABEL || /[\r\n]/.test(label) ? null : label,
  )

/** A login: letters, digits and hyphens (an underscore for a managed user), an app's `[bot]`. */
const LOGIN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}(?:\[bot\])?$/
/** A team, by its organization and its slug. */
const TEAM = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}\/[A-Za-z0-9_.-]{1,100}$/

/** The logins `value` names; an `@` before one is left out. */
export const loginsInputOf = (value: Value): NamesInput =>
  namesOf(value, (raw) => {
    const login = raw.replace(/^@/, "")
    return LOGIN.test(login) ? login : null
  })

/** The logins and the teams (`org/team`) `value` names. */
export const reviewersInputOf = (value: Value): NamesInput =>
  namesOf(value, (raw) => {
    const name = raw.replace(/^@/, "")
    return LOGIN.test(name) || TEAM.test(name) ? name : null
  })

/** Those of `wanted` that `held` does not have: GitHub does not tell case apart. */
export const missingOf = (
  wanted: ReadonlyArray<string>,
  held: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const has = new Set(held.map((one) => one.toLowerCase()))
  return wanted.filter((one) => !has.has(one.toLowerCase()))
}
