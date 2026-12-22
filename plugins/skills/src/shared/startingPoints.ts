import type { Text } from "@daive/sdk/contracts"
import { SkillsMessages } from "../messages.ts"
import { type NewFile, NO_FIELDS, type SkillFields } from "./skill.ts"

/**
 * A ready-made skill that a new one starts from: the person
 * copies it and changes it. Its instructions are in English, as a model reads them; `{{name}}`
 * stands for the new skill's name.
 */
export interface StartingPoint {
  readonly id: string
  readonly label: Text
  readonly description: Text
  readonly fields: Partial<SkillFields>
  readonly body: string
  /** Supporting files written with it. */
  readonly files: ReadonlyArray<NewFile>
}

const NAME = "{{name}}"

const STARTING_POINTS: ReadonlyArray<StartingPoint> = [
  {
    id: "manual",
    label: SkillsMessages.text("start.manual.label"),
    description: SkillsMessages.text("start.manual.description"),
    fields: {
      description: `Does one task on a target I name. Run it with /${NAME} [target].`,
      disableModelInvocation: true,
      argumentHint: "[target]",
      arguments: ["target"],
    },
    body: `# ${NAME}

Work on $target:

1. Read what $target is and where it lives.
2. Do the task, step by step.
3. Say what changed, and what is left to check.
`,
    files: [],
  },
  {
    id: "reference",
    label: SkillsMessages.text("start.reference.label"),
    description: SkillsMessages.text("start.reference.description"),
    fields: {
      description:
        "What our team agreed on for this topic. Use when writing or reviewing code that touches it.",
      userInvocable: false,
    },
    body: `# ${NAME}

## The rules

- One rule per line, the reason after it.

## Examples

Show one good example and one bad one.
`,
    files: [],
  },
  {
    id: "subagent-review",
    label: SkillsMessages.text("start.subagentReview.label"),
    description: SkillsMessages.text("start.subagentReview.description"),
    fields: {
      description: "Reviews the current changes in a separate subagent and reports findings.",
      context: "fork",
      agent: "Explore",
      allowedTools: ["Read", "Grep", "Glob"],
    },
    body: `# ${NAME}

Review the changes of this branch:

1. List the files that changed.
2. For each, look for what could break, what lacks a test, and what reads badly.
3. Report each finding with its file and line, the most serious first.
`,
    files: [],
  },
  {
    id: "repo-context",
    label: SkillsMessages.text("start.repoContext.label"),
    description: SkillsMessages.text("start.repoContext.description"),
    fields: {
      description:
        "Works from the repository's current state. Use when asked what changed or what to do next.",
      allowedTools: ["Bash(git status *)", "Bash(git diff *)"],
    },
    body: `# ${NAME}

## The repository now

!\`git status --short\`

## The changes

!\`git diff HEAD\`

## The task

From the state above, say what changed and propose the next step.
`,
    files: [],
  },
  {
    id: "with-script",
    label: SkillsMessages.text("start.withScript.label"),
    description: SkillsMessages.text("start.withScript.description"),
    fields: {
      description: "Runs a script that ships with the skill and explains its output.",
      allowedTools: [`Bash(\${CLAUDE_SKILL_DIR}/scripts/run.sh *)`],
    },
    body: `# ${NAME}

Run \`\${CLAUDE_SKILL_DIR}/scripts/run.sh $ARGUMENTS\`, then explain what it printed.
`,
    files: [
      {
        path: "scripts/run.sh",
        text: '#!/bin/sh\n# What the skill runs. Change it.\necho "Running with: $*"\n',
        executable: true,
      },
    ],
  },
]

export const startingPoints = (): ReadonlyArray<StartingPoint> => STARTING_POINTS

export const startingPointOf = (id: string): StartingPoint | undefined =>
  STARTING_POINTS.find((one) => one.id === id)

const named = (text: string, name: string) => text.replaceAll(NAME, name)

/** A starting point's fields and body for the skill `name`. */
export const startOf = (
  point: StartingPoint,
  name: string,
): { readonly fields: SkillFields; readonly body: string } => ({
  fields: {
    ...NO_FIELDS,
    ...point.fields,
    name,
    description: point.fields.description == null ? null : named(point.fields.description, name),
  },
  body: named(point.body, name),
})
