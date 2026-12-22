import { Issue, Text } from "@daive/sdk/contracts"
import { Schema } from "effect"

/**
 * Where a skill's folder lives: mine (`<Claude folder>/skills/`), a workspace's
 * (`<workspace path>/.claude/skills/`), or a Claude Code plugin's I installed, by its id
 * (`review-tools@market`).
 */
export const SkillPlace = Schema.Union([
  Schema.TaggedStruct("Mine", {}),
  Schema.TaggedStruct("Workspace", { workspace: Schema.String }),
  Schema.TaggedStruct("Plugin", { plugin: Schema.String }),
])
export type SkillPlace = typeof SkillPlace.Type

export const MINE: SkillPlace = { _tag: "Mine" }

/** Whether two places are the same. */
export const samePlace = (a: SkillPlace, b: SkillPlace): boolean =>
  a._tag === b._tag &&
  (a._tag === "Mine" ||
    (a._tag === "Workspace" && b._tag === "Workspace" && a.workspace === b.workspace) ||
    (a._tag === "Plugin" && b._tag === "Plugin" && a.plugin === b.plugin))

/** A key of a place, for maps and routes: `mine`, `w:<id>`, `p:<id>`. */
export const placeKey = (place: SkillPlace): string =>
  place._tag === "Mine"
    ? "mine"
    : place._tag === "Workspace"
      ? `w:${place.workspace}`
      : `p:${place.plugin}`

/**
 * Who may call a skill: `auto` (Claude loads it, `/name` runs it), `manual`
 * (`disable-model-invocation: true`), `claudeOnly` (`user-invocable: false`), `inactive` (both).
 */
export const Invocation = Schema.Literals(["auto", "manual", "claudeOnly", "inactive"])
export type Invocation = typeof Invocation.Type

export const SkillEffort = Schema.Literals(["low", "medium", "high", "xhigh", "max"])
export const SkillShell = Schema.Literals(["bash", "powershell"])

/**
 * The frontmatter of a `SKILL.md`, field by field as Claude Code documents them. `null`
 * is a field the file does not set. `hooks` is the YAML of its map, as written; `metadata` its
 * strings.
 */
export const SkillFields = Schema.Struct({
  name: Schema.NullOr(Schema.String),
  description: Schema.NullOr(Schema.String),
  whenToUse: Schema.NullOr(Schema.String),
  argumentHint: Schema.NullOr(Schema.String),
  arguments: Schema.NullOr(Schema.Array(Schema.String)),
  disableModelInvocation: Schema.NullOr(Schema.Boolean),
  userInvocable: Schema.NullOr(Schema.Boolean),
  allowedTools: Schema.NullOr(Schema.Array(Schema.String)),
  disallowedTools: Schema.NullOr(Schema.Array(Schema.String)),
  model: Schema.NullOr(Schema.String),
  effort: Schema.NullOr(Schema.String),
  context: Schema.NullOr(Schema.String),
  agent: Schema.NullOr(Schema.String),
  background: Schema.NullOr(Schema.Boolean),
  hooks: Schema.NullOr(Schema.String),
  paths: Schema.NullOr(Schema.Array(Schema.String)),
  shell: Schema.NullOr(Schema.String),
  metadata: Schema.NullOr(
    Schema.Array(Schema.Struct({ key: Schema.String, value: Schema.String })),
  ),
  license: Schema.NullOr(Schema.String),
  compatibility: Schema.NullOr(Schema.String),
})
export type SkillFields = typeof SkillFields.Type

/** A frontmatter that sets nothing. */
export const NO_FIELDS: SkillFields = {
  name: null,
  description: null,
  whenToUse: null,
  argumentHint: null,
  arguments: null,
  disableModelInvocation: null,
  userInvocable: null,
  allowedTools: null,
  disallowedTools: null,
  model: null,
  effort: null,
  context: null,
  agent: null,
  background: null,
  hooks: null,
  paths: null,
  shell: null,
  metadata: null,
  license: null,
  compatibility: null,
}

/** The name of each field in the file, in the order a new file writes them. */
export const FIELD_KEYS = {
  name: "name",
  description: "description",
  whenToUse: "when_to_use",
  argumentHint: "argument-hint",
  arguments: "arguments",
  disableModelInvocation: "disable-model-invocation",
  userInvocable: "user-invocable",
  allowedTools: "allowed-tools",
  disallowedTools: "disallowed-tools",
  model: "model",
  effort: "effort",
  context: "context",
  agent: "agent",
  background: "background",
  hooks: "hooks",
  paths: "paths",
  shell: "shell",
  metadata: "metadata",
  license: "license",
  compatibility: "compatibility",
} as const satisfies Record<keyof SkillFields, string>

export type FieldName = keyof SkillFields

/** The six fields of the open standard: a skill that uses only these works outside Claude Code. */
export const PORTABLE_FIELDS: ReadonlyArray<FieldName> = [
  "name",
  "description",
  "license",
  "compatibility",
  "metadata",
  "allowedTools",
]

/** A field the file holds that Claude Code does not know: kept as it is, shown read-only. */
export const UnknownField = Schema.Struct({ key: Schema.String, yaml: Schema.String })
export type UnknownField = typeof UnknownField.Type

/**
 * How the frontmatter was read: `none` (the file has none), `ok`, `retried` (not YAML as it is,
 * but YAML once its plain values holding `: ` are quoted: the form is filled from that), or
 * `invalid` (the editor shows the raw text only).
 */
export const FrontmatterState = Schema.Literals(["none", "ok", "retried", "invalid"])
export type FrontmatterState = typeof FrontmatterState.Type

/** A skill as the list shows it. */
export const SkillSummary = Schema.Struct({
  place: SkillPlace,
  /** The workspace's name, or the Claude Code plugin's; `null` for mine. */
  placeName: Schema.NullOr(Schema.String),
  /** Its folder under the place's skills folder: `review-pr`, `synced/notes`. */
  folder: Schema.String,
  /** Downloaded from claude.ai into `synced/`: read-only. */
  synced: Schema.Boolean,
  /** What is typed after `/`: its `name`, or its folder's; `<plugin>:<name>` for a plugin's. */
  command: Schema.String,
  description: Schema.NullOr(Schema.String),
  whenToUse: Schema.NullOr(Schema.String),
  argumentHint: Schema.NullOr(Schema.String),
  arguments: Schema.Array(Schema.String),
  invocation: Invocation,
  model: Schema.NullOr(Schema.String),
  effort: Schema.NullOr(Schema.String),
  context: Schema.NullOr(Schema.String),
  agent: Schema.NullOr(Schema.String),
  allowedTools: Schema.Array(Schema.String),
  /** Its folder, `~` for the home. */
  path: Schema.String,
  /** Where its folder links to, `~` for the home; `null` when it is no link. */
  linkTarget: Schema.NullOr(Schema.String),
  /** The fingerprint of its `SKILL.md` as read, which its deletion names; `null` unread. */
  digest: Schema.NullOr(Schema.String),
  /** Epoch milliseconds of the last change of its `SKILL.md`. */
  updatedAt: Schema.NullOr(Schema.Number),
  fileCount: Schema.Number,
  /** Its first files, `SKILL.md` first. */
  files: Schema.Array(Schema.String),
  issues: Schema.Array(Issue),
  /** Some problem keeps Claude Code from loading it, or from reading its fields. */
  blocked: Schema.Boolean,
  writable: Schema.Boolean,
  /** Why it is read-only, when it is. */
  readOnly: Schema.NullOr(Text),
  /** The command of my skill that hides this workspace's skill. */
  shadowedBy: Schema.NullOr(Schema.String),
})
export type SkillSummary = typeof SkillSummary.Type

/** A place whose skills could not be read. */
export const PlaceFailure = Schema.Struct({
  place: SkillPlace,
  placeName: Schema.NullOr(Schema.String),
  message: Text,
})
export type PlaceFailure = typeof PlaceFailure.Type

/** Everything the index holds. */
export const SkillIndexState = Schema.Struct({
  skills: Schema.Array(SkillSummary),
  /** Where a new skill may go: mine (when Claude Code has a folder), each available workspace. */
  places: Schema.Array(
    Schema.Struct({ place: SkillPlace, placeName: Schema.NullOr(Schema.String) }),
  ),
  failures: Schema.Array(PlaceFailure),
  /** The Claude folder, `~` for the home; `null` when Claude Code's environment names none. */
  claudeFolder: Schema.NullOr(Schema.String),
})
export type SkillIndexState = typeof SkillIndexState.Type

/** A file of a skill's folder. */
export const SkillFile = Schema.Struct({
  /** Relative to the skill's folder, `/` between segments. */
  path: Schema.String,
  kind: Schema.Literals(["file", "folder", "link"]),
  size: Schema.NullOr(Schema.Number),
  /** For a link: where it leads, never followed. */
  linkTarget: Schema.NullOr(Schema.String),
})
export type SkillFile = typeof SkillFile.Type

/** One skill in full, as the editor reads it. */
export const SkillDetail = Schema.Struct({
  summary: SkillSummary,
  /** The whole `SKILL.md`, as on disk. */
  text: Schema.String,
  state: FrontmatterState,
  /** What the YAML parser said, for `invalid` and `retried`. */
  yamlError: Schema.NullOr(Schema.String),
  fields: SkillFields,
  unknown: Schema.Array(UnknownField),
  body: Schema.String,
  files: Schema.Array(SkillFile),
  /** Files beyond the 500 listed. */
  moreFiles: Schema.Number,
  /** The fingerprint of `SKILL.md` as read: a save names it as its `base`. */
  digest: Schema.String,
})
export type SkillDetail = typeof SkillDetail.Type

/**
 * What the editor saves: the form (fields and body), or the raw text when the frontmatter could
 * not be read at all.
 */
export const SkillDraft = Schema.Union([
  Schema.TaggedStruct("Form", {
    /** The folder it goes to: the name, for a new skill or a rename. */
    folder: Schema.String,
    fields: SkillFields,
    body: Schema.String,
  }),
  Schema.TaggedStruct("Raw", { folder: Schema.String, text: Schema.String }),
])
export type SkillDraft = typeof SkillDraft.Type

/** A supporting file written with a new skill (a starting point's script). */
export const NewFile = Schema.Struct({
  /** Relative to the skill's folder: `scripts/run.sh`. */
  path: Schema.String,
  text: Schema.String,
  /** A script the skill runs: written with the execute bit. */
  executable: Schema.Boolean,
})
export type NewFile = typeof NewFile.Type

/** What a supporting file holds, as the editor opens it. */
export const SkillFileContent = Schema.Union([
  Schema.TaggedStruct("Text", { text: Schema.String, digest: Schema.String }),
  Schema.TaggedStruct("Binary", {}),
  Schema.TaggedStruct("TooLarge", { size: Schema.Number }),
])
export type SkillFileContent = typeof SkillFileContent.Type

/** The page of the skill `folder` of `place`, under the plugin's own route. */
export const skillPath = (place: SkillPlace, folder: string): string => {
  const path = folder.split("/").map(encodeURIComponent).join("/")
  return place._tag === "Mine"
    ? `/mine/${path}`
    : place._tag === "Workspace"
      ? `/w/${encodeURIComponent(place.workspace)}/${path}`
      : `/plugin/${encodeURIComponent(place.plugin)}/${path}`
}

/** The name of the file Claude Code reads in a skill's folder. */
export const SKILL_FILE = "SKILL.md"

/** The folder under mine where claude.ai skills are downloaded: not a skill. */
export const SYNCED_FOLDER = "synced"

/**
 * A draft of a new skill as its editor reads it: its `SKILL.md` read as a skill's,
 * the other files of its folder, and the place it was begun for.
 */
export const DraftSkill = Schema.Struct({
  id: Schema.String,
  /** Where it was begun for: the place its save proposes first. */
  place: SkillPlace,
  /** The starting point it was made from, if any. */
  start: Schema.NullOr(Schema.String),
  /** The draft's folder, `~` for the home: what Claude writes in. */
  path: Schema.String,
  text: Schema.String,
  state: FrontmatterState,
  yamlError: Schema.NullOr(Schema.String),
  fields: SkillFields,
  unknown: Schema.Array(UnknownField),
  body: Schema.String,
  files: Schema.Array(SkillFile),
  /** The fingerprint of `SKILL.md` as read: a write names it as its `base`. */
  digest: Schema.String,
  changedAt: Schema.Number,
})
export type DraftSkill = typeof DraftSkill.Type

/** A draft followed: as it stands, or gone (saved as the skill `savedAs`, a route, or discarded). */
export const SkillDraftState = Schema.Union([
  Schema.TaggedStruct("Draft", { draft: DraftSkill }),
  Schema.TaggedStruct("Gone", { savedAs: Schema.NullOr(Schema.String) }),
])
export type SkillDraftState = typeof SkillDraftState.Type

/** The origin a draft keeps: the place it was begun for, then its starting point (`mine start:x`). */
export const draftOriginOf = (place: SkillPlace, start: string | null): string =>
  start === null ? placeKey(place) : `${placeKey(place)} start:${start}`

/** The place and starting point of a draft's origin; mine when it says none. */
export const placeOfOrigin = (
  origin: string | null,
): { readonly place: SkillPlace; readonly start: string | null } => {
  const [key = "", rest = ""] = (origin ?? "").split(" ")
  const start = rest.startsWith("start:") ? rest.slice("start:".length) : null
  if (key.startsWith("w:") && key.length > 2) {
    return { place: { _tag: "Workspace", workspace: key.slice(2) }, start }
  }
  return { place: MINE, start }
}
