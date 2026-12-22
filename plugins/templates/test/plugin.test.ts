import { mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { pluginClient, TestApp, until } from "@daive/sandbox/testing"
import { newDraftId } from "@daive/sdk/contracts"
import { afterAll, assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import type { SourceState, Subject } from "../src/shared/index.ts"
import { blankFiles, blankMarkdown, TemplatesPlugin } from "../src/shared/index.ts"
import {
  link,
  markdownFiles,
  PLUGINS,
  refusal,
  templateText,
  testHome,
  textAt,
  viewText,
  writeTree,
} from "./fixtures.ts"

const world = testHome()
afterAll(() => rmSync(world.home, { recursive: true, force: true }))

const SECRET = "SECRET-OUTSIDE"
writeTree(world.outside, {
  "secret.ts": `export const secret = "${SECRET}"\n`,
  "whole/template.json": templateText(),
  "whole/src/index.tsx": viewText(SECRET),
})
const own = (name: string, files: Readonly<Record<string, string>>) =>
  writeTree(join(world.templates, name), { "template.json": templateText(), ...files })
own("good", { "src/index.tsx": viewText("One"), "fixtures/example.json": "{}" })
own("no-view", {})
own("broken", { "src/index.tsx": "export default function View() { return <p> }\n" })
own("linked", { "src/index.tsx": viewText("x", `import { secret } from "./secret"; secret;`) })
link(join(world.outside, "secret.ts"), join(world.templates, "linked", "src", "secret.ts"))
own("linked-folder", {
  "src/index.tsx": viewText("x", `import { secret } from "./far/secret"; secret;`),
})
link(world.outside, join(world.templates, "linked-folder", "src", "far"))
link(join(world.outside, "whole"), join(world.templates, "whole"))
own("text", { ...markdownFiles("# {{ inputs.title }}\n"), "src/index.tsx": viewText() })
own("text-wrong", markdownFiles("ok\n{{ inputs.no }}\n{{#if inputs.title}}\n", { outputs: [] }))
own("text-none", { "template.json": templateText({ format: "markdown" }) })
writeTree(join(world.templates, "Not A Name"), { "template.json": templateText() })

const source = (subject: Subject) =>
  Effect.gen(function* () {
    const templates = yield* pluginClient(TemplatesPlugin)
    const state: SourceState = yield* until(templates.WatchSource({ subject }), () => true)
    if (state._tag === "Gone") return yield* Effect.die("gone")
    return state
  })

layer(TestApp({ plugins: PLUGINS, home: world.home }), { excludeTestServices: true })(
  "the Templates plugin in the real app",
  (it) => {
    describe("the list", () => {
      it.effect("lists the folders, says what is wrong, and follows no link", () =>
        Effect.gen(function* () {
          const templates = yield* pluginClient(TemplatesPlugin)
          const all = yield* until(templates.WatchTemplates(), () => true)
          const line = (name: string) => {
            const one = all.find((it) => it.name === name)
            return one === undefined ? null : [one.state, one.issues.map((issue) => issue.code)]
          }
          assert.deepStrictEqual(line("good"), ["never", []])
          assert.deepStrictEqual(line("no-view"), ["problems", ["templates.issue.noView"]])
          assert.deepStrictEqual(line("linked"), ["problems", ["templates.issue.link"]])
          assert.deepStrictEqual(line("linked-folder"), ["problems", ["templates.issue.link"]])
          // A template that is itself a link, and a folder no template can have the name of.
          assert.isNull(line("whole"))
          assert.lengthOf(all, 8)
        }),
      )
    })

    describe("a Markdown template", () => {
      it.effect("is ready as it is, and says what is wrong at its place", () =>
        Effect.gen(function* () {
          const templates = yield* pluginClient(TemplatesPlugin)
          const all = yield* until(templates.WatchTemplates(), () => true)
          const info = (name: string) => all.find((one) => one.name === name)
          const issues = (name: string) => info(name)?.issues.map((one) => [one.code, one.at])
          assert.deepStrictEqual([info("text")?.state, issues("text")], ["ready", []])
          assert.deepStrictEqual(issues("text-wrong"), [
            ["templates.issue.markdownOutputs", "outputs"],
            ["templates.markdown.unknownRef", "src/index.md:2:1"],
            ["templates.markdown.neverClosed", "src/index.md:3:1"],
          ])
          assert.deepStrictEqual(issues("text-none"), [["templates.issue.noText", "src/index.md"]])
          // The code left beside the text is none of it: nothing here gets to the compiler.
          const { files } = yield* source({ template: "text" })
          assert.deepStrictEqual(files.map((one) => one.path).toSorted(), [
            "src/index.md",
            "template.json",
          ])
          const refused = "templates.refused.markdown"
          const subject = { template: "text" }
          assert.strictEqual(yield* refusal(templates.CompileTemplate({ name: "text" })), refused)
          assert.strictEqual(
            yield* refusal(templates.ListPreview({ subject, digest: "" })),
            refused,
          )
        }),
      )

      it.effect("leaves the views as they are: a text beside one is not of it", () =>
        Effect.gen(function* () {
          const before = yield* source({ template: "good" })
          writeTree(join(world.templates, "good"), { "src/index.md": "{{ nope" })
          const after = yield* source({ template: "good" })
          rmSync(join(world.templates, "good", "src/index.md"))
          assert.deepStrictEqual(after, before)
        }),
      )

      it.effect("is saved from a draft without compiling", () =>
        Effect.gen(function* () {
          const templates = yield* pluginClient(TemplatesPlugin)
          const id = newDraftId(Date.now(), Math.random())
          yield* templates.CreateDraft({
            id,
            files: blankMarkdown("My text"),
            from: null,
            origin: null,
          })
          yield* templates.WriteFile({
            subject: { draft: id },
            path: "src/index.md",
            content: "Hello {{ inputs.title }}\n",
            base: null,
          })
          yield* templates.SaveDraft({ id, name: "my-text" })
          yield* until(templates.WatchTemplates(), (all) =>
            all.some((one) => one.name === "my-text" && one.state === "ready"),
          )
          yield* templates.DeleteTemplate({ name: "my-text" })
        }),
      )
    })

    describe("compiling", () => {
      it.effect("shows a version until I compile again, and says that the code changed", () =>
        Effect.gen(function* () {
          const templates = yield* pluginClient(TemplatesPlugin)
          const stateOf = (state: string) =>
            until(templates.WatchTemplates(), (all) =>
              all.some((one) => one.name === "good" && one.state === state),
            )
          const first = yield* templates.CompileTemplate({ name: "good" })
          assert.strictEqual(first._tag, "Compiled")
          yield* stateOf("compiled")
          writeTree(join(world.templates, "good"), { "src/index.tsx": viewText("Two") })
          yield* stateOf("changed")
          // The preview compiles the code of now, and moves nothing.
          const subject = { template: "good" }
          const { digest } = yield* source(subject)
          const preview = yield* templates.ListPreview({ subject, digest })
          assert.strictEqual(preview._tag, "Compiled")
          assert.strictEqual(preview.digest, digest)
          yield* stateOf("changed")
          yield* templates.CompileTemplate({ name: "good" })
          yield* stateOf("compiled")
        }),
      )

      it.effect("gives the problems where they are", () =>
        Effect.gen(function* () {
          const templates = yield* pluginClient(TemplatesPlugin)
          const made = yield* templates.CompileTemplate({ name: "broken" })
          assert.strictEqual(made._tag, "Failed")
          if (made._tag !== "Failed") return
          assert.strictEqual(made.problems[0]?.file, "src/index.tsx")
          assert.strictEqual(made.problems[0]?.line, 1)
          const all = yield* until(templates.WatchTemplates(), (list) =>
            list.some((one) => one.name === "broken" && one.state === "problems"),
          )
          assert.isNull(all.find((one) => one.name === "broken")?.compiledAt)
        }),
      )

      it.effect("reads nothing through a link, a file's or a folder's", () =>
        Effect.gen(function* () {
          const templates = yield* pluginClient(TemplatesPlugin)
          for (const name of ["linked", "linked-folder"]) {
            const made = yield* templates.CompileTemplate({ name })
            assert.strictEqual(made._tag, "Failed", name)
            assert.notInclude(JSON.stringify(made), SECRET)
          }
          assert.strictEqual(
            yield* refusal(templates.CompileTemplate({ name: "whole" })),
            "templates.refused.unknown",
          )
        }),
      )
    })

    describe("writing", () => {
      it.effect("writes the files of a template, no other, and never through a link", () =>
        Effect.gen(function* () {
          const templates = yield* pluginClient(TemplatesPlugin)
          const write = (template: string, path: string, content: string | null, base = null) =>
            templates.WriteFile({ subject: { template }, path, content, base })
          yield* write("good", "src/parts/Row.tsx", "export const Row = () => null\n")
          assert.include(textAt(join(world.templates, "good/src/parts/Row.tsx")) ?? "", "Row")
          yield* write("good", "src/parts/Row.tsx", null)
          assert.isNull(textAt(join(world.templates, "good/src/parts/Row.tsx")))
          for (const path of [
            "../x.ts",
            "src/../../x.ts",
            "/tmp/x.ts",
            ".git/config",
            "src/x.js",
          ]) {
            assert.strictEqual(
              yield* refusal(write("good", path, "x")),
              "templates.refused.path",
              path,
            )
          }
          assert.strictEqual(
            yield* refusal(write("linked", "src/secret.ts", "x")),
            "templates.issue.link",
          )
          assert.strictEqual(
            yield* refusal(write("linked-folder", "src/far/secret.ts", "x")),
            "templates.issue.link",
          )
          assert.include(textAt(join(world.outside, "secret.ts")) ?? "", SECRET)
        }),
      )

      it.effect("refuses to write over what changed since I read it", () =>
        Effect.gen(function* () {
          const templates = yield* pluginClient(TemplatesPlugin)
          const subject = { template: "good" }
          yield* templates.WriteFile({ subject, path: "src/note.ts", content: "1", base: "" })
          writeTree(join(world.templates, "good"), { "src/note.ts": "theirs" })
          assert.strictEqual(
            yield* refusal(
              templates.WriteFile({ subject, path: "src/note.ts", content: "2", base: "1" }),
            ),
            "templates.refused.changed",
          )
          yield* templates.WriteFile({ subject, path: "src/note.ts", content: null, base: null })
        }),
      )
    })

    describe("a draft", () => {
      it.effect("is saved once, as I saw it, compiled, under a name that is free", () =>
        Effect.gen(function* () {
          const templates = yield* pluginClient(TemplatesPlugin)
          const id = newDraftId(Date.now(), Math.random())
          yield* templates.CreateDraft({
            id,
            files: blankFiles("My view"),
            from: null,
            origin: null,
          })
          const save = (name: string) => refusal(templates.SaveDraft({ id, name }))
          assert.strictEqual(yield* save("good"), "templates.refused.nameTaken")
          assert.strictEqual(yield* save("Not a name"), "templates.refused.name")
          yield* templates.SaveDraft({ id, name: "mine" })
          yield* until(templates.WatchTemplates(), (all) =>
            all.some((one) => one.name === "mine" && one.state === "compiled"),
          )
          assert.isNotNull(textAt(join(world.templates, "mine", "src/index.tsx")))
          const drafts = yield* until(templates.WatchDrafts(), () => true)
          assert.isUndefined(drafts.find((one) => one.id === id))
        }),
      )

      it.effect("copies a template without its links, and one deleted is gone", () =>
        Effect.gen(function* () {
          const templates = yield* pluginClient(TemplatesPlugin)
          const id = newDraftId(Date.now(), Math.random())
          yield* templates.CreateDraft({ id, files: [], from: "linked", origin: null })
          const { files } = yield* source({ draft: id })
          assert.deepStrictEqual(files.map((one) => one.path).toSorted(), [
            "src/index.tsx",
            "template.json",
          ])
          yield* templates.DiscardDraft({ id })
          mkdirSync(join(world.templates, "gone"), { recursive: true })
          own("gone", { "src/index.tsx": viewText() })
          yield* until(templates.WatchTemplates(), (all) => all.some((one) => one.name === "gone"))
          yield* templates.DeleteTemplate({ name: "gone" })
          assert.isNull(textAt(join(world.templates, "gone", "template.json")))
          assert.strictEqual(
            yield* refusal(templates.DeleteTemplate({ name: "gone" })),
            "templates.refused.unknown",
          )
        }),
      )
    })

    it.effect("refuses a view that is not kept, whatever its number says", () =>
      Effect.gen(function* () {
        const templates = yield* pluginClient(TemplatesPlugin)
        for (const id of ["nothing1", "../shown", "", "../../settings"]) {
          assert.strictEqual(
            yield* refusal(templates.ListRender({ id })),
            "templates.refused.render",
          )
        }
      }),
    )
  },
)
