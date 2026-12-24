import { pathToFileURL } from "node:url"
import { SettingsField } from "@daive/sdk/contracts"
import { type AnyCatalog, CatalogRegistry } from "@daive/sdk/i18n"
import { Option, Schema } from "effect"
import type { PluginSource } from "./PluginSource.ts"

/**
 * What a plugin cannot work without, and does not know by itself: its required settings that have
 * no default. It is what `daive setup` asks of whoever installs a project, from what each plugin
 * declares: nothing here knows a plugin. The rest is in its settings, once Daive runs.
 */
export interface Question {
  /** The setting's name. */
  readonly name: string
  /** `secret`: it goes to the vault, and never in a file of the project. */
  readonly kind: "text" | "url" | "secret"
  readonly label: string
  readonly help: string | null
  readonly placeholder: string | null
  /** Where the plugin sends this secret, when that is known already. */
  readonly to: string | null
  /** The question whose answer is the address this secret is sent to. */
  readonly toAnswerOf: string | null
}

export interface PluginQuestions {
  readonly plugin: string
  readonly name: string
  readonly questions: ReadonlyArray<Question>
}

const decodeFields = Schema.decodeUnknownOption(Schema.Array(SettingsField))

/** What `fields` leave to ask, their words read by `words`. Pure. */
export const questionsIn = (
  fields: ReadonlyArray<SettingsField>,
  words: (text: SettingsField["label"]) => string,
): ReadonlyArray<Question> => {
  const isAsked = (field: SettingsField) =>
    (field.type === "secret" && field.required === true) ||
    (field.type === "text" && field.required === true && field.default === undefined)
  return fields.filter(isAsked).map((field): Question => {
    const sentTo = field.type === "secret" ? field.sentTo : undefined
    const holder = fields.find((one) => one.name === sentTo)
    const known = holder !== undefined && "default" in holder ? holder.default : sentTo
    return {
      name: field.name,
      kind: field.type === "secret" ? "secret" : urlOrText(field),
      label: words(field.label),
      help: field.help === undefined ? null : words(field.help),
      placeholder: ("placeholder" in field ? field.placeholder : undefined) ?? null,
      to: typeof known === "string" && /^https?:/.test(known) ? known : null,
      toAnswerOf: holder !== undefined && isAsked(holder) ? holder.name : null,
    }
  })
}

const urlOrText = (field: SettingsField) =>
  field.type === "text" && field.format === "url" ? "url" : "text"

const defaultOf = async (file: string | undefined): Promise<unknown> => {
  if (file === undefined) return undefined
  const module: { readonly default?: unknown } = await import(pathToFileURL(file).href)
  return module.default
}

/** The questions of each of `plugins` that has some, read from its server side and its words. */
export const questionsOf = async (
  plugins: ReadonlyArray<PluginSource>,
): Promise<ReadonlyArray<PluginQuestions>> => {
  const asked: Array<PluginQuestions> = []
  for (const { id, manifest, entries } of plugins) {
    const side = await defaultOf(entries.server)
    const settings = typeof side === "object" && side !== null && "settings" in side
    const fields = settings ? Option.getOrElse(decodeFields(side.settings), () => []) : []
    if (fields.length === 0) continue
    const words = new CatalogRegistry()
    const catalogs = await defaultOf(entries.messages)
    if (Array.isArray(catalogs)) {
      for (const catalog of catalogs as ReadonlyArray<AnyCatalog>) words.register(catalog)
    }
    const questions = questionsIn(fields, (text) => words.render(text, "en"))
    if (questions.length > 0) asked.push({ plugin: id, name: manifest.name, questions })
  }
  return asked
}
