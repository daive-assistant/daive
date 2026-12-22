import { type Issue, issueOf, type Text } from "@daive/sdk/contracts"
import { SkillsMessages } from "../../messages.ts"
import { invocationOf, isBlocking, skillIssues } from "../../shared/rules.ts"
import {
  SKILL_FILE,
  type SkillFile,
  type SkillPlace,
  type SkillSummary,
} from "../../shared/skill.ts"
import { effectiveFields, type ReadSkill } from "./frontmatter.ts"

/** `path` with `~` for `home`. */
export const tilde = (path: string, home: string | null): string =>
  home !== null && home !== "" && (path === home || path.startsWith(`${home}/`))
    ? `~${path.slice(home.length)}`
    : path

/** Whether `child` is `parent` or lies inside it. */
export const isInside = (child: string, parent: string): boolean => {
  const base = parent.endsWith("/") ? parent.slice(0, -1) : parent
  return child === base || child.startsWith(`${base}/`)
}

/** What a summary is made of, as the index found it. */
export interface SummaryInput {
  readonly place: SkillPlace
  readonly placeName: string | null
  readonly folder: string
  readonly synced: boolean
  /** The Claude plugin's name, for a plugin's skill: its command is `<plugin>:<name>`. */
  readonly pluginName: string | null
  /** `null` when the file could not be read (`problem` says why). */
  readonly read: ReadSkill | null
  readonly problem: Text | null
  /** The fingerprint of its text, `null` when it could not be read. */
  readonly digest: string | null
  readonly path: string
  readonly linkTarget: string | null
  readonly updatedAt: number | null
  readonly files: ReadonlyArray<SkillFile>
  readonly fileCount: number
  readonly readOnly: Text | null
}

/** The last segment of a folder: `notes` for `synced/notes`. */
export const folderNameOf = (folder: string): string => folder.split("/").at(-1) ?? folder

/** The summary of one skill; `shadowedBy` is the index's to set once every place is read. */
export const summaryOf = (input: SummaryInput): SkillSummary => {
  const folderName = folderNameOf(input.folder)
  const read = input.read
  const fields = read === null ? null : effectiveFields(read)
  const issues: Array<Issue> = []
  if (input.problem !== null) issues.push(issueOf(input.problem))
  if (read !== null) {
    if (read.state === "invalid" || read.state === "retried") {
      issues.push(
        issueOf(
          SkillsMessages.text("issue.invalidYaml", { reason: read.yamlError ?? "" }),
          "frontmatter",
        ),
      )
    } else if (read.wrongTypes.length > 0) {
      issues.push(
        issueOf(
          SkillsMessages.text("issue.invalidSchema", { fields: read.wrongTypes.join(", ") }),
          "frontmatter",
        ),
      )
    }
    // A frontmatter that does not read says nothing of its fields: that one problem is enough.
    if (read.state !== "invalid") {
      issues.push(
        ...skillIssues({
          place: input.place,
          folderName,
          synced: input.synced,
          fields: read.fields,
          body: read.body,
        }),
      )
    }
  }
  const name = fields?.name ?? folderName
  const command = input.pluginName === null ? name : `${input.pluginName}:${name}`
  return {
    place: input.place,
    placeName: input.placeName,
    folder: input.folder,
    synced: input.synced,
    command,
    description: fields?.description ?? null,
    whenToUse: fields?.whenToUse ?? null,
    argumentHint: fields?.argumentHint ?? null,
    arguments: fields?.arguments ?? [],
    invocation: fields === null ? "auto" : invocationOf(fields),
    model: fields?.model ?? null,
    effort: fields?.effort ?? null,
    context: fields?.context ?? null,
    agent: fields?.agent ?? null,
    allowedTools: fields?.allowedTools ?? [],
    path: input.path,
    linkTarget: input.linkTarget,
    digest: input.digest,
    updatedAt: input.updatedAt,
    fileCount: input.fileCount,
    files: input.files.slice(0, 8).map((file) => file.path),
    issues,
    blocked: issues.some(isBlocking) || read === null,
    writable: input.readOnly === null && read !== null,
    readOnly: input.readOnly,
    shadowedBy: null,
  }
}

/**
 * The skills with `shadowedBy` set: a workspace's skill that has the command of one of mine is
 * hidden by it (Claude Code: personal before project).
 */
export const withShadowing = (skills: ReadonlyArray<SkillSummary>): ReadonlyArray<SkillSummary> => {
  const mine = new Set(skills.filter((one) => one.place._tag === "Mine").map((one) => one.command))
  return skills.map((one) =>
    one.place._tag === "Workspace" && mine.has(one.command)
      ? { ...one, shadowedBy: one.command }
      : one,
  )
}

/** `SKILL.md` first, then by path. */
export const byFileOrder = (a: SkillFile, b: SkillFile): number =>
  Number(b.path === SKILL_FILE) - Number(a.path === SKILL_FILE) ||
  a.path.localeCompare(b.path, "en")

/** By command, then by place (mine first). */
export const bySkillOrder = (a: SkillSummary, b: SkillSummary): number =>
  a.command.localeCompare(b.command, "en", { sensitivity: "base", numeric: true }) ||
  PLACE_ORDER[a.place._tag] - PLACE_ORDER[b.place._tag] ||
  (a.placeName ?? "").localeCompare(b.placeName ?? "", "en")

const PLACE_ORDER = { Mine: 0, Workspace: 1, Plugin: 2 } as const
