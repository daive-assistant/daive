import {
  InputName,
  InputSpec,
  Issue,
  isFileType,
  literal,
  OutputSpec,
  someType,
  type Text,
  Value,
} from "@daive/sdk/contracts"
import { Schema } from "effect"

/** The kind of action of a template: `template:<name>`. */
export const TEMPLATE_KIND = "template"

/** A template's description, in its folder. */
export const TEMPLATE_FILE = "template.json"

/** The view: its default export is a React component of `{ inputs, data }`. */
export const VIEW_FILE = "src/index.tsx"

/** The text of a Markdown template, in the small language of `markdown.ts`: it has no code. */
export const MARKDOWN_FILE = "src/index.md"

/** The one output of a Markdown template: its text. */
export const MARKDOWN_OUTPUT = "markdown"

/** The folder of the code: the only one the bundler gets. */
export const SOURCES_FOLDER = "src"

/** The folder of the samples: `fixtures/<name>.json`. */
export const FIXTURES_FOLDER = "fixtures"

/** The version of `template.json` this plugin reads and writes. */
export const TEMPLATE_FILE_VERSION = 1

/** Lower case, digits and `-`: the pattern of a template's name and of a sample's. */
export const TEMPLATE_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/

/** A template's name: its folder's. */
export const TemplateName = Schema.String.check(Schema.isPattern(TEMPLATE_NAME_PATTERN))
export type TemplateName = typeof TemplateName.Type

/** Whether `name` can be a template's: what a folder must be called to be read as one. */
export const isTemplateName = (name: string): boolean => TEMPLATE_NAME_PATTERN.test(name)

/** What a template's folder holds at most of what Daive reads: its files, each up to a size. */
export const TEMPLATE_LIMITS = { files: 64, fileBytes: 512 * 1024 } as const

/** Where a template's data comes from: one of my scripts, whose declared outputs it gets. */
export const TemplateData = Schema.Struct({
  /** The script's name. */
  script: Schema.String,
  /**
   * What the script is given: its input, by the template's input it takes its value from. Without
   * it, each input of the script takes the template's of the same name.
   */
  inputs: Schema.optionalKey(Schema.Record(Schema.String, InputName)),
})
export type TemplateData = typeof TemplateData.Type

/** `template.json`, as a person or Claude writes it, in git. */
export const TemplateFile = Schema.Struct({
  version: Schema.Literal(TEMPLATE_FILE_VERSION),
  /** A short title ("Open merge requests"). */
  label: Schema.String,
  /** One sentence: what it shows. */
  description: Schema.String,
  /** `markdown`: it gives a text (`src/index.md`). Without it, it is a view (`src/index.tsx`). */
  format: Schema.optionalKey(Schema.Literal("markdown")),
  inputs: Schema.Array(InputSpec),
  /** None: its data is what it is given (by Claude, by a sample). */
  data: Schema.optionalKey(TemplateData),
  /**
   * What it gives back once I filled it in: with them it is a form, which ends by `onSuccess` (these
   * outputs) or `onError` (a `FormError`). None: a page, which I read, then go on.
   */
  outputs: Schema.optionalKey(Schema.Array(OutputSpec)),
})
export type TemplateFile = typeof TemplateFile.Type

/** Whether a template gives a text, rather than a view. */
export const isMarkdown = (file: Pick<TemplateFile, "format">): boolean =>
  file.format === "markdown"

/** Whether a template gives outputs back once filled in; without any it only shows. */
export const isForm = (file: Pick<TemplateFile, "format" | "outputs">): boolean =>
  !isMarkdown(file) && file.outputs !== undefined

/**
 * The text of a template among its `files`, `null` for a view. While its `template.json` does not
 * read (`file` null), the files it has say which it is.
 */
export const markdownOf = (
  file: TemplateFile | null,
  files: ReadonlyArray<{ readonly path: string; readonly content: string }>,
): string | null => {
  const text = files.find((one) => one.path === MARKDOWN_FILE)?.content
  const markdown =
    file === null
      ? text !== undefined && !files.some((one) => one.path === VIEW_FILE)
      : isMarkdown(file)
  return markdown ? (text ?? "") : null
}

/** Values by name: a template's inputs, or its data. */
export const Values = Schema.Record(Schema.String, Value)
export type Values = typeof Values.Type

/** What a form tells when it cannot give its outputs: a sentence, and what goes with it. */
export const FormError = Schema.Struct({
  message: Schema.NonEmptyString.check(Schema.isMaxLength(2_000)),
  /** A short name for it (`no-branch`). */
  code: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(100))),
  details: Schema.optionalKey(Value),
})
export type FormError = typeof FormError.Type

/** How a form ended, or a page I read (`Success`, without outputs). */
export const FormAnswer = Schema.TaggedUnion({
  Success: { outputs: Values },
  Error: { error: FormError },
})
export type FormAnswer = typeof FormAnswer.Type

/** The most characters of a form's error its run keeps, and a workflow reads. */
const ERROR_SHOWN = 800

/** A form's error as one text: `[code] message`, then its details as JSON. */
export const formErrorText = ({ message, code, details }: FormError): string => {
  const head = code === undefined || code.trim() === "" ? message : `[${code.trim()}] ${message}`
  const more =
    details === undefined || details === null
      ? ""
      : `\n${typeof details === "string" ? details : JSON.stringify(details)}`
  const whole = `${head}${more}`
  return whole.length > ERROR_SHOWN ? `${whole.slice(0, ERROR_SHOWN - 1)}…` : whole
}

/** `fixtures/<name>.json`: inputs and data to look at the view with, nothing run. */
export const Sample = Schema.Struct({
  inputs: Schema.optionalKey(Values),
  data: Schema.optionalKey(Values),
})
export type Sample = typeof Sample.Type

/** The title of a template: its name without one. */
export const titleOf = (name: string, file: TemplateFile | null): Text =>
  literal(file === null || file.label.trim() === "" ? name : file.label.trim())

/**
 * Where a template stands on this machine. `problems`: its folder has some, or its code as it is
 * now did not compile. `never`: never compiled here. `changed`: compiled, its code changed since.
 * `ready`: a Markdown template, which is read as it is: there is nothing to compile.
 */
export const TemplateState = Schema.Literals(["compiled", "changed", "never", "problems", "ready"])
export type TemplateState = typeof TemplateState.Type

/** A template as the list shows it. */
export const TemplateInfo = Schema.Struct({
  name: TemplateName,
  /** `null` when `template.json` cannot be read (an issue says why). */
  file: Schema.NullOr(TemplateFile),
  issues: Schema.Array(Issue),
  /** The text of a Markdown template; `null` for a view. */
  text: Schema.NullOr(Schema.String),
  /** The digest of its code (`src/`). */
  digest: Schema.String,
  state: TemplateState,
  /** Its last compilation here; `null` without one. */
  compiledAt: Schema.NullOr(Schema.Number),
})
export type TemplateInfo = typeof TemplateInfo.Type

/** Whether a template may have an input or an output of this type: what a form can give, and JSON can hold. */
export const isTemplateInput = (type: InputSpec["type"]): boolean =>
  !someType(type, (one) => isFileType(one) || (typeof one === "object" && "target" in one))

/** A name made of a title: "Open merge requests" is `open-merge-requests`. */
export const nameOfLabel = (label: string): string =>
  label
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/, "")

/** Whether the editor may write `path` in a template's folder: what Daive reads of it, no more. */
export const isTemplatePath = (path: string): boolean => {
  if (path === TEMPLATE_FILE || path === MARKDOWN_FILE) return true
  const parts = path.split("/")
  if (parts.some((part) => !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(part))) return false
  if (parts[0] === FIXTURES_FOLDER) {
    return (
      parts.length === 2 &&
      isTemplateName((parts[1] ?? "").replace(/\.json$/, "")) &&
      path.endsWith(".json")
    )
  }
  return parts[0] === SOURCES_FOLDER && parts.length > 1 && /\.(?:tsx?|css|json)$/.test(path)
}

/** The samples among `files`, by name; one that does not read has none. */
export const samplesOf = (
  files: ReadonlyArray<{ readonly path: string; readonly content: string }>,
): ReadonlyArray<{ readonly name: string; readonly sample: Sample | null }> =>
  files.flatMap(({ path, content }) => {
    const name = /^fixtures\/(.+)\.json$/.exec(path)?.[1]
    if (name === undefined) return []
    const read = decodeSample(content)
    return [{ name, sample: read._tag === "Some" ? read.value : null }]
  })

const decodeSample = Schema.decodeUnknownOption(Schema.fromJsonString(Sample))
