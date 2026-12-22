import type { AskForm, Value } from "@daive/sdk/contracts"

/** The most choices a digit picks (`1` … `9`). */
export const DIGIT_CHOICES = 9

/** The values the card starts from: each field's default. */
export const askDefaultsOf = (form: AskForm): Readonly<Record<string, unknown>> =>
  Object.fromEntries(
    form.fields.flatMap((field) =>
      field.default === undefined ? [] : [[field.name, field.default] as const],
    ),
  )

/**
 * What the card sends of what I typed: the fields of the form only, an empty one left out (its
 * default then holds, and the server says when it was required).
 */
export const askValuesOf = (
  form: AskForm,
  typed: Readonly<Record<string, unknown>>,
): Readonly<Record<string, Value>> =>
  Object.fromEntries(
    form.fields.flatMap((field) => {
      const value = typed[field.name]
      if (value === undefined || value === null || value === "") return []
      return [[field.name, value as Value] as const]
    }),
  )

/** The choice a digit key picks: `1` the first, … `9` the ninth; else `null`. */
export const choiceOfKey = (form: AskForm, key: string): string | null => {
  if (!/^[1-9]$/.test(key)) return null
  const index = Number(key) - 1
  return index < DIGIT_CHOICES ? (form.choices[index]?.name ?? null) : null
}
