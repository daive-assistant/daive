import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { pluginClient, TestApp, textKeyOf, until } from "@daive/sandbox/testing"
import { newDraftId } from "@daive/sdk/contracts"
import { afterAll, assert, layer } from "@effect/vitest"
import { Effect } from "effect"
import { PAGES, releaseNote, TELL, TELL_FOLDER, TELL_VIEW } from "../src/sandbox/samples.ts"
import { type Draft, type PageDocument, PagesPlugin, pageText } from "../src/shared/index.ts"

const PLUGINS = ["../../scripts", "../../templates", ".."].map((one) =>
  fileURLToPath(new URL(one, import.meta.url)),
)
const home = realpathSync(mkdtempSync(join(tmpdir(), "daive-pages-test-")))
afterAll(() => rmSync(home, { recursive: true, force: true }))
const authored = join(home, "authored")

const write = (file: string, text: string) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}
const TELL_PAGE = PAGES[TELL] as PageDocument
const pageFile = (name: string) => join(authored, "pages", `${name}.json`)
const viewFile = join(authored, "templates", TELL, "src", "index.tsx")
const scriptFile = join(authored, "scripts", TELL, "script.ts")
for (const { path, content } of TELL_VIEW) write(join(authored, "templates", TELL, path), content)
for (const [path, text] of Object.entries(TELL_FOLDER)) {
  write(join(authored, "scripts", TELL, path), text)
}
write(pageFile(TELL), pageText(TELL_PAGE))
write(pageFile("broken"), "{ not json")

const refusal = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(effect), textKeyOf)

const pagesWhen = (ok: (names: ReadonlyArray<string>) => boolean) =>
  Effect.gen(function* () {
    const pages = yield* pluginClient(PagesPlugin)
    const state = yield* until(
      pages.WatchPages(),
      (it) => it.views.length > 0 && it.scripts.length > 0 && ok(it.pages.map((one) => one.name)),
    )
    return state.pages
  })
const page = (name: string) =>
  Effect.gen(function* () {
    const found = (yield* pagesWhen((names) => names.includes(name))).find(
      (one) => one.name === name,
    )
    return found ?? (yield* Effect.die(`no page ${name}`))
  })
const draftWhen = (id: string, ok: (draft: Draft) => boolean) =>
  Effect.gen(function* () {
    const pages = yield* pluginClient(PagesPlugin)
    const state = yield* until(
      pages.WatchDraft({ id }),
      (it) => it._tag === "Draft" && ok(it as Draft),
    )
    return state as Draft
  })
/** The folder of a draft, where Claude writes. */
const folderOf = (id: string) => join(home, "data", "pages", "drafts", id)

layer(TestApp({ plugins: PLUGINS, home }), { excludeTestServices: true })(
  "the Pages plugin in the real app",
  (it) => {
    it.effect("lists my pages with what they join, and one that does not read with why", () =>
      Effect.gen(function* () {
        const tell = yield* page(TELL)
        assert.deepStrictEqual(tell.issues, [])
        assert.strictEqual(tell.view?.name, TELL)
        assert.strictEqual(tell.script?.name, TELL)
        const broken = yield* page("broken")
        assert.isNull(broken.document)
        assert.isAbove(broken.issues.length, 0)
        const pages = yield* pluginClient(PagesPlugin)
        const made = yield* pages.ListView({ name: TELL, digest: tell.view?.digest ?? "" })
        assert.strictEqual(made._tag, "Compiled")
      }),
    )

    it.effect("saves a page over what I read, never over another nor over a change", () =>
      Effect.gen(function* () {
        const pages = yield* pluginClient(PagesPlugin)
        const document = { ...TELL_PAGE, title: "Another" }
        const save = (name: string, previous: string | null, base: string | null) =>
          pages.SavePage({ previous, name, document, base })
        assert.strictEqual(yield* refusal(save(TELL, null, null)), "pages.refused.taken")
        assert.strictEqual(yield* refusal(save("../out", null, null)), "pages.refused.name")
        assert.strictEqual(
          yield* refusal(
            pages.SavePage({
              previous: null,
              name: "none",
              document: { ...document, view: "gone" },
              base: null,
            }),
          ),
          "pages.refused.issues",
        )
        assert.isFalse(existsSync(pageFile("none")))
        yield* save("another", null, null)
        const { digest } = yield* page("another")
        write(pageFile("another"), pageText({ ...document, title: "By a pull" }))
        assert.strictEqual(
          yield* refusal(save("another", "another", digest)),
          "pages.refused.changed",
        )
        assert.strictEqual(
          yield* refusal(pages.DeletePage({ name: "another", base: digest })),
          "pages.refused.changed",
        )
        const now = yield* until(pages.WatchPages(), (state) =>
          state.pages.some((one) => one.document?.title === "By a pull"),
        )
        const base = now.pages.find((one) => one.name === "another")?.digest ?? ""
        yield* save("renamed", "another", base)
        assert.deepStrictEqual(
          [existsSync(pageFile("another")), existsSync(pageFile("renamed"))],
          [false, true],
        )
        yield* pages.DeletePage({ name: "renamed", base: (yield* page("renamed")).digest })
        assert.isFalse(existsSync(pageFile("renamed")))
        // What it joined stays.
        assert.isTrue(existsSync(viewFile) && existsSync(scriptFile))
      }),
    )

    it.effect(
      "a new page puts its view, its script and itself in their places, approving none",
      () =>
        Effect.gen(function* () {
          const pages = yield* pluginClient(PagesPlugin)
          const id = newDraftId(1_700_000_000_000, 0.4)
          yield* pages.CreateWithClaude({ id, words: "A release note" }).pipe(Effect.ignore)
          const folder = folderOf(id)
          const { page: document, view, script } = releaseNote(false)
          write(join(folder, "page.json"), pageText(document))
          // Without its script yet: nothing of it is saved.
          for (const { path, content } of view) write(join(folder, "view", path), content)
          yield* draftWhen(id, (one) => one.view?.own === true && one.document?.title !== "")
          assert.strictEqual(
            yield* refusal(pages.SaveDraft({ id, name: "release" })),
            "pages.refused.issues",
          )
          assert.isFalse(existsSync(join(authored, "templates", "release")))
          for (const [path, text] of Object.entries(script))
            write(join(folder, "script", path), text)
          const draft = yield* draftWhen(
            id,
            (one) => one.script !== null && one.issues.length === 0,
          )
          assert.strictEqual(
            (yield* pages.ListDraftView({ id, digest: draft.view?.digest ?? "" }))._tag,
            "Compiled",
          )
          // Its name is a template's already: the three stay in the draft.
          write(join(authored, "templates", "taken", "template.json"), "{}")
          yield* until(pages.WatchPages(), (it) => it.views.some((one) => one.name === "taken"))
          yield* Effect.flip(pages.SaveDraft({ id, name: "taken" }))
          assert.isFalse(existsSync(join(authored, "scripts", "taken")))
          assert.isFalse(existsSync(pageFile("taken")))

          assert.deepStrictEqual(yield* pages.SaveDraft({ id, name: "release" }), {
            name: "release",
          })
          const saved = yield* page("release")
          assert.deepStrictEqual(
            [saved.document?.view, saved.document?.script, saved.issues],
            ["release", "release", []],
          )
          assert.isFalse(existsSync(folder))
          assert.isFalse(saved.script?.approved)
        }),
    )

    it.effect("a working copy changes nothing until its save, then only what changed", () =>
      Effect.gen(function* () {
        const pages = yield* pluginClient(PagesPlugin)
        const { id } = yield* pages.EditPage({ name: TELL })
        assert.deepStrictEqual(yield* pages.EditPage({ name: TELL }), { id })
        const draft = yield* draftWhen(id, (one) => one.view !== null && one.script !== null)
        assert.deepStrictEqual(
          [draft.page, draft.view?.name, draft.view?.changed, draft.script?.changed],
          [TELL, TELL, false, false],
        )
        const before = readFileSync(viewFile, "utf8")
        const code = readFileSync(scriptFile, "utf8").replace("Nothing to do", "Nothing for you")
        write(join(folderOf(id), "script", "script.ts"), code)
        yield* draftWhen(id, (one) => one.script?.changed === true)
        assert.notStrictEqual(readFileSync(scriptFile, "utf8"), code)
        yield* pages.WriteDraft({
          id,
          document: { ...TELL_PAGE, title: "Tell them" },
          base: draft.digest,
        })
        yield* pages.SaveDraft({ id, name: "ignored" })
        assert.strictEqual(readFileSync(scriptFile, "utf8"), code)
        assert.strictEqual(readFileSync(viewFile, "utf8"), before)
        const saved = yield* until(pages.WatchPages(), (state) =>
          state.pages.some((one) => one.document?.title === "Tell them"),
        )
        assert.isUndefined(saved.pages.find((one) => one.name === "ignored"))
      }),
    )

    it.effect("refuses to save a working copy over a script that changed meanwhile", () =>
      Effect.gen(function* () {
        const pages = yield* pluginClient(PagesPlugin)
        const { id } = yield* pages.EditPage({ name: TELL })
        yield* draftWhen(id, (one) => one.script !== null)
        const mine = `${readFileSync(scriptFile, "utf8")}// mine\n`
        const theirs = `${readFileSync(scriptFile, "utf8")}// theirs\n`
        write(join(folderOf(id), "script", "script.ts"), mine)
        yield* draftWhen(id, (one) => one.script?.changed === true)
        write(scriptFile, theirs)
        yield* until(pages.WatchPages(), () => true)
        yield* Effect.sleep("300 millis")
        assert.strictEqual(
          yield* refusal(pages.SaveDraft({ id, name: TELL })),
          "scripts.refused.changedOnDisk",
        )
        assert.strictEqual(readFileSync(scriptFile, "utf8"), theirs)
        yield* pages.DiscardDraft({ id })
        assert.isFalse(existsSync(folderOf(id)))
      }),
    )
  },
)
