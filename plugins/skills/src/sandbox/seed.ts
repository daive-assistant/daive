import { SandboxControl, type SeedContext } from "@daive/sdk/sandbox"
import { Effect, FileSystem, Path } from "effect"

/** The repository the seed adds as a workspace, with skills of its own. */
export const DEMO_REPO = "skills-demo"

/** The skill of mine the sandbox makes an agent of, two arguments and a tool without asking. */
export const REVIEW_CHANGES = "review-changes"

/** The id of the Claude Code plugin the seed installs, and its skill. */
export const DEMO_PLUGIN = "writing-tools@demo-market"

/** A `SKILL.md`: its frontmatter lines, then its body. */
export const skillFile = (frontmatter: ReadonlyArray<string>, body: string) =>
  `---\n${frontmatter.join("\n")}\n---\n\n${body.trim()}\n`

/** My own skills, in `<Claude folder>/skills/<folder>/`: every path relative to that folder. */
export const MY_SKILLS: Readonly<Record<string, string>> = {
  [`${REVIEW_CHANGES}/SKILL.md`]: skillFile(
    [
      `name: ${REVIEW_CHANGES}`,
      "description: Reviews the changes of a branch, with one thing to look at first.",
      'argument-hint: "[branch] [focus]"',
      "arguments: [branch, focus]",
      "disable-model-invocation: true",
      "allowed-tools: Bash(git diff *) Bash(git log *) Read",
    ],
    `
# Review the changes of $branch

1. Read the commits with \`git log main..$branch\`, then the diff with \`git diff main...$branch\`.
2. Look at $focus first, then at what could break, what lacks a test, and what reads badly.
3. Give each finding a file and a line, the most serious first. Follow [the checklist](checklist.md).
`,
  ),
  [`${REVIEW_CHANGES}/checklist.md`]:
    "# Checklist\n\n- Errors are handled where they happen\n- A changed behavior has a test\n- Names say what things are\n",
  "standup/SKILL.md": skillFile(
    [
      "name: standup",
      "description: Drafts my standup notes from yesterday's commits.",
      "disable-model-invocation: true",
      'argument-hint: "[day]"',
      "arguments: [day]",
      "allowed-tools: Bash(git log *)",
    ],
    `
Read the commits of $day with \`git log --since\`, then write three short lists:
what I did, what I do next, and what blocks me.
`,
  ),
  "explain-code/SKILL.md": skillFile(
    [
      "name: explain-code",
      "description: Explains a piece of code with a diagram and an analogy. Use when asked how some code works.",
      "x-team: platform # read by our own tooling",
    ],
    `
Start with an analogy from everyday life, then draw the flow as an ASCII diagram,
then walk through the code step by step. End with one common mistake.
`,
  ),
  "naming-rules/SKILL.md": skillFile(
    [
      "name: naming-rules",
      "description: How we name things. Use when writing or reviewing code that adds a name.",
      "user-invocable: false",
      "paths: [src/**/*.ts]",
    ],
    `
- A function says what it gives back, not how.
- No abbreviation a new colleague would ask about.
`,
  ),
  "old-changelog/SKILL.md": skillFile(
    [
      "name: old-changelog",
      "description: Writes the changelog the way we did before the release notes.",
      "disable-model-invocation: true",
      "user-invocable: false",
    ],
    "List the commits since the last tag, one line each.",
  ),
  "synced/meeting-notes/SKILL.md": skillFile(
    [
      "name: meeting-notes",
      "description: Turns raw notes of a meeting into decisions, owners and dates.",
    ],
    "Read the notes, then write the decisions, who owns each, and by when.",
  ),
}

/** The skills of the `skills-demo` repository, under `.claude/skills/`. */
export const DEMO_SKILLS: Readonly<Record<string, string>> = {
  "triage-issue/SKILL.md": skillFile(
    [
      "name: triage-issue",
      "description: Finds where a reported problem comes from, in a separate subagent.",
      'argument-hint: "<issue> [--deep]"',
      "context: fork",
      "agent: Explore",
      "effort: high",
    ],
    `
Read the report: $ARGUMENTS

Find the code it is about, say what probably causes it, and name the files to change.
`,
  ),
  "deploy-staging/SKILL.md": skillFile(
    [
      "name: deploy-staging",
      "description: Deploys the demo service to the staging environment.",
      "disable-model-invocation: true",
      "allowed-tools: Bash(npm run build)",
    ],
    `
The last commit: !\`git log -1 --oneline\`

Run \`npm run build\`, then \`npm run deploy:staging\`, and report the URL it prints.
`,
  ),
  "explain-code/SKILL.md": skillFile(
    [
      "name: explain-code",
      "description: Explains the code of this repository, the way the team likes it.",
    ],
    "Explain the code in plain words, with the names this repository uses.",
  ),
  "release-check/SKILL.md":
    "---\nname: release-check\ndescription: [this list is never closed\n---\n\nCheck that the version, the changelog and the tag agree.\n",
}

/** The skill of the Claude Code plugin `writing-tools`, under its `skills/`. */
export const PLUGIN_SKILLS: Readonly<Record<string, string>> = {
  "shorten/SKILL.md": skillFile(
    [
      "name: shorten",
      "description: Makes a text shorter without losing what it says.",
      'argument-hint: "[text or file]"',
    ],
    "Shorten $ARGUMENTS: cut what repeats, keep the facts, the numbers and the names.",
  ),
}

/** Writes `files` under `root`, creating the folders. */
export const writeTree = (root: string, files: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    for (const [relative, text] of Object.entries(files)) {
      const file = path.join(root, relative)
      yield* fs.makeDirectory(path.dirname(file), { recursive: true })
      yield* fs.writeFileString(file, text)
    }
  })

/** `files` under `folder`. */
const under = (folder: string, files: Readonly<Record<string, string>>) =>
  Object.fromEntries(
    Object.entries(files).map(([relative, text]) => [`${folder}/${relative}`, text]),
  )

/** The Claude folder of the sandbox, under its own user home: never mine. */
const claudeFolderOf = (path: Path.Path, userHome: string) => path.join(userHome, ".claude")

/** The seed `ready`: my skills, a Claude Code plugin's, then a workspace with its own. */
export const seedSkills = (seed: Pick<SeedContext, "userHome" | "repos" | "workspaces">) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const claude = claudeFolderOf(path, seed.userHome)
    const installed = path.join(claude, "plugins", "cache", "demo-market", "writing-tools", "1.0.0")
    yield* writeTree(claude, {
      ...under("skills", MY_SKILLS),
      "plugins/installed_plugins.json": `${JSON.stringify(
        {
          version: 2,
          plugins: { [DEMO_PLUGIN]: [{ scope: "user", installPath: installed, version: "1.0.0" }] },
        },
        null,
        2,
      )}\n`,
    })
    yield* writeTree(installed, {
      ".claude-plugin/plugin.json": `${JSON.stringify({ name: "writing-tools", version: "1.0.0" })}\n`,
      ...under("skills", PLUGIN_SKILLS),
    })
    const repo = yield* seed.repos.create({
      name: DEMO_REPO,
      files: {
        ...under(".claude/skills", DEMO_SKILLS),
        "README.md": "# skills-demo\n\nA small repository with skills of its own.\n",
      },
    })
    yield* seed.workspaces.add({ path: repo, name: DEMO_REPO })
  })

/** What `skill-edited` writes: `standup`, its description changed by someone else. */
export const EDITED_STANDUP = skillFile(
  [
    "name: standup",
    "description: Drafts my standup notes from yesterday's commits and open reviews.",
    "disable-model-invocation: true",
    'argument-hint: "[day]"',
    "arguments: [day]",
    "allowed-tools: Bash(git log *)",
  ],
  `
Read the commits of $day with \`git log --since\`, and the reviews I was asked for,
then write three short lists: what I did, what I do next, and what blocks me.
`,
)

/** What `skill-added` writes: a personal skill, which the list shows without a refresh. */
export const ADDED_SKILL = skillFile(
  [
    "name: release-notes",
    "description: Writes release notes from the merged requests since the last tag.",
  ],
  "List what was merged since the last tag, grouped by feature, fix and chore.",
)

/** Writes `text` as `<my skills>/<folder>/SKILL.md`. */
export const writeMySkill = (folder: string, text: string) =>
  Effect.gen(function* () {
    const control = yield* SandboxControl
    const path = yield* Path.Path
    yield* writeTree(path.join(claudeFolderOf(path, control.userHome), "skills"), {
      [`${folder}/SKILL.md`]: text,
    })
  })
