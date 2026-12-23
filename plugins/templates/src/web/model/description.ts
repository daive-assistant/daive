import type { MyScript } from "@daive/plugin-scripts/shared"
import { FieldType, type InputSpec } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { mappingOf } from "../../shared/issues.ts"
import { nameOfLabel, type TemplateFile, type Values } from "../../shared/template.ts"

/** What the settings change of `template.json`. */
export type DescriptionChange = Partial<Pick<TemplateFile, "label" | "description">> & {
  /** `null`: no script. */
  readonly data?: TemplateFile["data"] | null
}

/**
 * The text of `template.json` with `change` in it, everything else as it was, fields Daive does not
 * know included; `null` when the text is not a JSON object.
 */
export const describedText = (text: string, change: DescriptionChange): string | null => {
  try {
    const held: unknown = JSON.parse(text)
    if (typeof held !== "object" || held === null || Array.isArray(held)) return null
    const next: Record<string, unknown> = { ...held, ...change }
    if (change.data === null) delete next.data
    return `${JSON.stringify(next, null, 2)}\n`
  } catch {
    return null
  }
}

const encodeType = Schema.encodeSync(FieldType)

/** The text of `template.json` with the type of its input, or output, `index` now `type`. */
export const typedText = (
  text: string,
  side: "inputs" | "outputs",
  index: number,
  type: FieldType,
): string | null => {
  try {
    const held: unknown = JSON.parse(text)
    if (typeof held !== "object" || held === null || !(side in held)) return null
    const specs: unknown = (held as Record<string, unknown>)[side]
    if (!Array.isArray(specs) || index >= specs.length) return null
    const next = specs.map((one: object, at) =>
      at === index ? { ...one, type: encodeType(type) } : one,
    )
    return `${JSON.stringify({ ...held, [side]: next }, null, 2)}\n`
  } catch {
    return null
  }
}

/** The data of a template once its script's input `input` takes its input `from` (`null`: none). */
export const mappedData = (
  file: TemplateFile,
  script: Pick<MyScript, "name" | "inputs">,
  input: string,
  from: string | null,
): TemplateFile["data"] => {
  const { [input]: _, ...rest } = mappingOf(file, script)
  return { script: script.name, inputs: from === null ? rest : { ...rest, [input]: from } }
}

/** The values a form starts from: the defaults of `specs`. */
export const defaultsOf = (specs: ReadonlyArray<InputSpec>): Values =>
  Object.fromEntries(
    specs.flatMap((one) => (one.default === undefined ? [] : [[one.name, one.default]])),
  )

/** `base`, or `base-2`, `base-3`…: the first that `taken` does not hold. */
export const freeName = (base: string, taken: ReadonlySet<string>): string => {
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base}-${n}`)) n += 1
  return `${base}-${n}`
}

/** The name offered to a template titled `label`. */
export const offeredName = (label: string, taken: ReadonlySet<string>): string =>
  freeName(nameOfLabel(label) || "view", taken)

/** The sample a preview opens on: the one that says the most, never the empty state first. */
export const firstSample = (
  samples: ReadonlyArray<{ readonly name: string; readonly sample: unknown }>,
): string | null => {
  let first: { readonly name: string; readonly size: number } | null = null
  for (const { name, sample } of samples) {
    const size = JSON.stringify(sample)?.length ?? 0
    if (first === null || size > first.size) first = { name, size }
  }
  return first?.name ?? null
}
