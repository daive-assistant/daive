import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { coreClient, pluginClient, TestApp } from "@daive/sandbox/testing"
import { afterAll, assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { MINE, NO_FIELDS, type SkillPlace, SkillsPlugin } from "../src/shared/index.ts"
import { first, link, PLUGINS, refusal, skillText, testHome, writeTree } from "./fixtures.ts"

const world = testHome()
afterAll(() => rmSync(world.home, { recursive: true, force: true }))

const api = join(world.userHome, "api")
const COMMENTED = [
  "---",
  "# Kept as I wrote it",
  "name: standup",
  "description: My standup.",
  "allowed-tools: Bash(git log *) Read",
  "x-team: platform",
  "---",
  "Read the log of $day.",
  "",
].join("\n")
writeTree(world.skills, {
  "standup/SKILL.md": COMMENTED,
  "standup/notes.md": "# Notes\n",
  "standup/logo.png": "\u0000PNG",
})
writeTree(world.outside, { "far/SKILL.md": skillText("description: Lives elsewhere.") })
link(join(world.outside, "far"), join(world.skills, "far"))
link(join(world.outside), join(world.skills, "standup", "escape"))
writeTree(world.outside, { "theirs/outsider/SKILL.md": skillText("description: Not here.") })
// A repository whose skills folder is a link out of it.
writeTree(api, { "README.md": "# api\n" })
link(join(world.outside, "theirs"), join(api, ".claude", "skills"))

const skillsClient = pluginClient(SkillsPlugin)

layer(TestApp({ plugins: PLUGINS, home: world.home }), { excludeTestServices: true })(
  "the Skills editor in the real app",
  (it) => {
    describe("reading", () => {
      it.effect("reads a skill in full, its unknown fields and its files", () =>
        Effect.gen(function* () {
          const skills = yield* skillsClient
          const detail = yield* skills.ListSkill({ place: MINE, folder: "standup" })
          assert.strictEqual(detail.text, COMMENTED)
          assert.strictEqual(detail.state, "ok")
          assert.deepStrictEqual(detail.fields.allowedTools, ["Bash(git log *)", "Read"])
          assert.deepStrictEqual(
            detail.unknown.map((one) => one.key),
            ["x-team"],
          )
          assert.deepStrictEqual(
            detail.files.map((one) => [one.path, one.kind]),
            [
              ["SKILL.md", "file"],
              ["escape", "link"],
              ["logo.png", "file"],
              ["notes.md", "file"],
            ],
          )
          const missing = yield* refusal(skills.ListSkill({ place: MINE, folder: "nope" }))
          assert.strictEqual(missing, "skills.refused.notFound")
        }),
      )

      it.effect("opens a text file, tells a binary one, never follows a link", () =>
        Effect.gen(function* () {
          const skills = yield* skillsClient
          const notes = yield* skills.ListSkillFile({
            place: MINE,
            folder: "standup",
            path: "notes.md",
          })
          assert.strictEqual(notes._tag === "Text" ? notes.text : null, "# Notes\n")
          const logo = yield* skills.ListSkillFile({
            place: MINE,
            folder: "standup",
            path: "logo.png",
          })
          assert.strictEqual(logo._tag, "Binary")
          for (const path of ["escape/far/SKILL.md", "../far/SKILL.md", "/etc/hosts", ".x"]) {
            const exit = yield* refusal(
              skills.ListSkillFile({ place: MINE, folder: "standup", path }),
            )
            assert.strictEqual(exit, "skills.refused.path", path)
          }
        }),
      )
    })

    describe("writing", () => {
      it.effect("previews what a save writes, and the save writes exactly that", () =>
        Effect.gen(function* () {
          const skills = yield* skillsClient
          const detail = yield* skills.ListSkill({ place: MINE, folder: "standup" })
          const draft = {
            _tag: "Form" as const,
            folder: "standup",
            fields: { ...detail.fields, description: "My daily standup.", arguments: ["day"] },
            body: detail.body,
          }
          const preview = yield* skills.PreviewSkill({ original: detail.text, draft })
          assert.include(preview.text, "# Kept as I wrote it")
          assert.include(preview.text, "x-team: platform")
          assert.include(preview.text, "allowed-tools: Bash(git log *) Read")
          const saved = yield* skills.SaveSkill({
            place: MINE,
            previous: "standup",
            draft,
            base: detail.digest,
          })
          const written = readFileSync(join(world.skills, "standup", "SKILL.md"), "utf8")
          assert.strictEqual(written, preview.text)
          assert.strictEqual(saved.summary.description, "My daily standup.")

          // Saved again on the old digest: the file changed since.
          const stale = yield* refusal(
            skills.SaveSkill({
              place: MINE,
              previous: "standup",
              draft,
              base: detail.digest,
            }),
          )
          assert.strictEqual(stale, "skills.refused.changed")
        }),
      )

      it.effect("renames a skill, its files with it; refuses a name taken or kept", () =>
        Effect.gen(function* () {
          const skills = yield* skillsClient
          writeTree(world.skills, {
            "deploy/SKILL.md": skillText("name: deploy\ndescription: Deploys."),
            "deploy/scripts/run.sh": "#!/bin/sh\necho ok\n",
          })
          const { digest } = yield* skills.ListSkill({ place: MINE, folder: "deploy" })
          const to = (folder: string) =>
            skills.SaveSkill({
              place: MINE,
              previous: "deploy",
              draft: {
                _tag: "Form",
                folder,
                fields: { ...NO_FIELDS, name: folder, description: "Deploys." },
                body: "Run it.\n",
              },
              base: digest,
            })
          for (const name of ["standup", "anthropic-skills", "../deploy", "Deploy It"]) {
            assert.strictEqual(yield* refusal(to(name)), "skills.refused.invalid", name)
          }
          const renamed = yield* to("ship")
          assert.strictEqual(renamed.summary.folder, "ship")
          assert.isTrue(statSync(join(world.skills, "ship", "scripts", "run.sh")).isFile())
          assert.isFalse(existsSync(join(world.skills, "deploy")))
        }),
      )

      it.effect("never writes where the index says it is read-only", () =>
        Effect.gen(function* () {
          const core = yield* coreClient
          const workspace = yield* core.AddWorkspace({ path: api, name: "api" })
          const skills = yield* skillsClient
          const place: SkillPlace = { _tag: "Workspace", workspace: workspace.id }
          const state = yield* first(skills.WatchSkills(), (one) =>
            one.skills.some((skill) => skill.folder === "outsider"),
          )
          const outsider = state.skills.find((one) => one.folder === "outsider")
          assert.isFalse(outsider?.writable)
          const inTheirs = yield* refusal(
            skills.SaveSkill({
              place,
              previous: "outsider",
              draft: { _tag: "Raw", folder: "outsider", text: "x" },
              base: outsider?.digest ?? "",
            }),
          )
          assert.strictEqual(inTheirs, "skills.readOnly.linkOutside")

          const far = yield* skills.ListSkill({ place: MINE, folder: "far" })
          assert.isFalse(far.summary.writable)
          const outside = yield* refusal(
            skills.SaveSkillFile({
              place: MINE,
              folder: "far",
              path: "more.md",
              text: "no",
              base: null,
            }),
          )
          assert.strictEqual(outside, "skills.readOnly.linkOutside")
          assert.strictEqual(
            yield* refusal(skills.DeleteSkill({ place: MINE, folder: "far", base: far.digest })),
            "skills.readOnly.linkOutside",
          )
          assert.strictEqual(
            yield* refusal(
              skills.SaveSkill({
                place: { _tag: "Plugin", plugin: "any" },
                previous: "x",
                draft: { _tag: "Raw", folder: "x", text: "x" },
                base: "",
              }),
            ),
            "skills.refused.readOnly",
          )
        }),
      )

      it.effect("saves a supporting file, refusing a stale one and a new one that exists", () =>
        Effect.gen(function* () {
          const skills = yield* skillsClient
          const opened = yield* skills.ListSkillFile({
            place: MINE,
            folder: "standup",
            path: "notes.md",
          })
          const base = opened._tag === "Text" ? opened.digest : null
          yield* skills.SaveSkillFile({
            place: MINE,
            folder: "standup",
            path: "notes.md",
            text: "# Notes\n\nMore.\n",
            base,
          })
          assert.strictEqual(
            readFileSync(join(world.skills, "standup", "notes.md"), "utf8"),
            "# Notes\n\nMore.\n",
          )
          writeFileSync(join(world.skills, "standup", "notes.md"), "changed by hand\n")
          const stale = yield* refusal(
            skills.SaveSkillFile({
              place: MINE,
              folder: "standup",
              path: "notes.md",
              text: "mine",
              base,
            }),
          )
          assert.strictEqual(stale, "skills.refused.changed")
          const exists = yield* refusal(
            skills.SaveSkillFile({
              place: MINE,
              folder: "standup",
              path: "notes.md",
              text: "mine",
              base: null,
            }),
          )
          assert.strictEqual(exists, "skills.refused.fileExists")
          const skillFile = yield* refusal(
            skills.SaveSkillFile({
              place: MINE,
              folder: "standup",
              path: "SKILL.md",
              text: "x",
              base: null,
            }),
          )
          assert.strictEqual(skillFile, "skills.refused.path")
        }),
      )

      it.effect("keeps a script executable when it is saved again", () =>
        Effect.gen(function* () {
          const skills = yield* skillsClient
          const script = join(world.skills, "standup", "run.sh")
          writeFileSync(script, "#!/bin/sh\n", { mode: 0o755 })
          const at = { place: MINE, folder: "standup", path: "run.sh" }
          const read = yield* skills.ListSkillFile(at)
          const base = read._tag === "Text" ? read.digest : null
          yield* skills.SaveSkillFile({ ...at, text: "#!/bin/sh\necho ok\n", base })
          assert.strictEqual(statSync(script).mode & 0o111, 0o111)
        }),
      )
    })

    describe("deleting", () => {
      it.effect("deletes the folder of the skill I saw, not one changed since", () =>
        Effect.gen(function* () {
          const skills = yield* skillsClient
          writeTree(world.skills, {
            "gone/SKILL.md": skillText("description: Soon gone."),
            "gone/notes/more.md": "more\n",
          })
          const seen = yield* skills.ListSkill({ place: MINE, folder: "gone" })
          assert.strictEqual(seen.summary.digest, seen.digest)
          const file = join(world.skills, "gone", "SKILL.md")
          writeFileSync(file, skillText("description: Changed by hand."))
          assert.strictEqual(
            yield* refusal(skills.DeleteSkill({ place: MINE, folder: "gone", base: seen.digest })),
            "skills.refused.changed",
          )
          assert.isTrue(existsSync(file))
          const now = yield* skills.ListSkill({ place: MINE, folder: "gone" })
          yield* skills.DeleteSkill({ place: MINE, folder: "gone", base: now.digest })
          assert.isFalse(existsSync(join(world.skills, "gone")))
          const state = yield* first(skills.WatchSkills(), () => true)
          assert.isUndefined(state.skills.find((one) => one.folder === "gone"))
        }),
      )

      it.effect("of a linked skill, deletes the link alone", () =>
        Effect.gen(function* () {
          const skills = yield* skillsClient
          const kept = join(world.claude, "elsewhere")
          writeTree(kept, { "SKILL.md": skillText("description: Kept elsewhere.") })
          link(kept, join(world.skills, "linked"))
          yield* skills.RefreshSkills()
          const { digest } = yield* skills.ListSkill({ place: MINE, folder: "linked" })
          yield* skills.DeleteSkill({ place: MINE, folder: "linked", base: digest })
          assert.isFalse(existsSync(join(world.skills, "linked")))
          assert.isTrue(existsSync(join(kept, "SKILL.md")))
        }),
      )
    })
  },
)
