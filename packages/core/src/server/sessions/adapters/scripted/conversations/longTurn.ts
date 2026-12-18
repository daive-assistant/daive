import { conversation, type Step, step } from "@daive/sdk/sandbox"

/** The files the rename goes through, one edit each. */
const FILES = [
  "src/users/repository.ts",
  "src/users/service.ts",
  "src/users/routes.ts",
  "src/auth/session.ts",
  "src/auth/middleware.ts",
  "src/billing/customer.ts",
  "src/billing/invoice.ts",
  "src/notifications/mailer.ts",
  "src/admin/users.ts",
  "src/admin/audit.ts",
  "src/api/me.ts",
  "src/api/teams.ts",
  "test/users.test.ts",
  "test/auth.test.ts",
  "test/billing.test.ts",
  "test/admin.test.ts",
]

const rename = (file: string): Step =>
  step.tool({
    tool: "Edit",
    input: {
      file_path: file,
      old_string: "await getUser(id)",
      new_string: "await fetchUser(id)",
      replace_all: true,
    },
    result: `The file ${file} has been updated successfully.`,
  })

/** The edits of `files`, the first being file `from + 1`, with a word every four files. */
const renames = (files: ReadonlyArray<string>, from = 0): ReadonlyArray<Step> =>
  files.flatMap((file, index) =>
    (from + index + 1) % 4 === 0 && from + index + 1 < FILES.length
      ? [rename(file), step.say(`${from + index + 1} files of ${FILES.length}.`)]
      : [rename(file)],
  )

/** The cue a long turn holds on, halfway: a test stops the server there. */
export const LONG_TURN_MIDWAY = "long-turn-midway"

/**
 * A long turn: a rename across sixteen files, one edit at a time. Halfway it holds until
 * `Happen("long-turn-midway")`, so that a test stops the server in the middle at any pace. The
 * next message (`continue`) goes through the rest again and ends.
 */
export const longTurn = conversation("long-turn", {
  turns: [
    [
      step.think("The rename touches sixteen files. I go one by one to keep each change readable."),
      step.say("I rename `getUser` to `fetchUser` across the repository, file by file."),
      step.tool({
        tool: "Grep",
        input: { pattern: "getUser\\(", path: ".", output_mode: "files_with_matches" },
        result: FILES.join("\n"),
      }),
      ...renames(FILES.slice(0, 8)),
      step.waitCue({ name: LONG_TURN_MIDWAY }),
      ...renames(FILES.slice(8), 8),
      step.say("The sixteen files now use `fetchUser`."),
    ],
    [
      step.say("I go on where I stopped and check each file."),
      ...renames(FILES.slice(8), 8),
      step.tool({
        tool: "Bash",
        input: { command: "npm run typecheck", description: "Typecheck the project" },
        result: "> api@1.4.0 typecheck\n> tsc --noEmit",
      }),
      step.say("Done: the rename is complete and the project compiles."),
    ],
  ],
})
