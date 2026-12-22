import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { coreClient, pluginClient, TestApp } from "@daive/sandbox/testing"
import { isUnderWay, newDraftId } from "@daive/sdk/contracts"
import { afterAll, assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import sandbox from "../src/sandbox/index.ts"
import { AUTHOR_PROMPT_DEFAULT, renderAuthorPrompt } from "../src/shared/author.ts"
import {
  MINE,
  NO_FIELDS,
  type SkillDraft,
  type SkillPlace,
  SkillsPlugin,
} from "../src/shared/index.ts"
import { first, PLUGINS, refusal, skillText, testHome, writeTree } from "./fixtures.ts"

const world = testHome()
afterAll(() => rmSync(world.home, { recursive: true, force: true }))

writeTree(world.skills, { "standup/SKILL.md": skillText("description: My standup.") })

const skillsClient = pluginClient(SkillsPlugin)

const freshId = () => newDraftId(Date.now(), Math.random())

const newOf = (
  more: { readonly place?: SkillPlace; readonly start?: string; readonly draft?: SkillDraft } = {},
) => ({
  id: freshId(),
  place: more.place ?? MINE,
  start: more.start ?? null,
  draft: more.draft ?? null,
  author: null,
})

/** The session `id`, as the core holds it now. */
const sessionOf = (id: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const all = yield* first(core.WatchSessions(), (held) => held.some((one) => one.id === id))
    const found = all.find((one) => one.id === id)
    assert.isDefined(found)
    return found as NonNullable<typeof found>
  })

const form = (name: string, description: string, body: string): SkillDraft => ({
  _tag: "Form",
  folder: name,
  fields: { ...NO_FIELDS, name, description },
  body,
})

layer(
  TestApp({
    plugins: PLUGINS,
    home: world.home,
    conversations: sandbox.conversations ?? [],
  }),
  { excludeTestServices: true },
)("the drafts of new skills in the real app", (it) => {
  describe("a draft, from New skill to its first save", () => {
    it.effect("is made once, listed, followed, written, and moved into my skills", () =>
      Effect.gen(function* () {
        const skills = yield* skillsClient
        const asked = newOf()
        const { id, digest } = yield* skills.CreateSkillDraft(asked)
        assert.strictEqual(id, asked.id)
        // Asked again (an answer lost): the same one, as it is.
        const twice = yield* skills.CreateSkillDraft({
          ...asked,
          draft: form("other", "Not this.", ""),
        })
        assert.strictEqual(twice.digest, digest)
        const listed = yield* first(skills.WatchSkillDrafts(), (all) =>
          all.some((one) => one.id === id),
        )
        assert.strictEqual(listed.find((one) => one.id === id)?.origin, "mine")

        const opened = yield* first(skills.WatchSkillDraft({ id }), (s) => s._tag === "Draft")
        assert(opened._tag === "Draft")
        assert.deepStrictEqual(opened.draft.place, MINE)
        assert.strictEqual(opened.draft.fields.name, null)

        // The form's autosave, then a stale one.
        const written = yield* skills.WriteSkillDraft({
          id,
          draft: form("notes", "Writes my notes.", "Write them short."),
          base: opened.draft.digest,
        })
        assert.strictEqual(
          yield* refusal(
            skills.WriteSkillDraft({ id, draft: form("x", "y", "z"), base: opened.draft.digest }),
          ),
          "core.draft.changed",
        )
        const followed = yield* first(
          skills.WatchSkillDraft({ id }),
          (s) => s._tag === "Draft" && s.draft.digest === written.digest,
        )
        assert(followed._tag === "Draft")
        assert.strictEqual(followed.draft.fields.name, "notes")

        // Claude writes a supporting file in the draft: the editor lists it.
        const { session } = yield* skills.OpenSkillDock({ draft: id, skill: null })
        const made = yield* sessionOf(session)
        const folder = made.cwd
        assert.isTrue(folder.endsWith(`/drafts/${id}`))
        // The setting `authorMode`, "Ask me" by default.
        assert.strictEqual(made.permissionMode, "default")
        assert.strictEqual(made.origin?.label, `draft:${id}`)
        const core = yield* coreClient
        yield* core.SendToSession({ id: session, text: "Hello" })
        yield* first(core.WatchSessions(), (all) =>
          all.some((one) => one.id === session && !isUnderWay(one.status)),
        )
        writeFileSync(join(folder, "reference.md"), "# Notes\n")
        const withFile = yield* first(
          skills.WatchSkillDraft({ id }),
          (s) => s._tag === "Draft" && s.draft.files.some((one) => one.path === "reference.md"),
        )
        assert(withFile._tag === "Draft")
        assert.strictEqual(withFile.draft.files[0]?.path, "SKILL.md")

        // A name taken is refused, and the draft stays.
        assert.strictEqual(
          yield* refusal(
            skills.PromoteSkillDraft({
              id,
              place: MINE,
              draft: form("standup", "Mine.", "Body."),
            }),
          ),
          "skills.refused.invalid",
        )
        assert.isTrue(existsSync(folder))

        const saved = yield* skills.PromoteSkillDraft({
          id,
          place: MINE,
          draft: form("notes", "Writes my notes.", "Write them short."),
        })
        assert.strictEqual(saved.summary.folder, "notes")
        assert.isFalse(existsSync(folder))
        const target = join(world.skills, "notes")
        assert.include(readFileSync(join(target, "SKILL.md"), "utf8"), "Write them short.")
        assert.isTrue(existsSync(join(target, "reference.md")))
        assert.isFalse(existsSync(join(target, ".daive")))
        const gone = yield* first(skills.WatchSkillDraft({ id }), (s) => s._tag === "Gone")
        assert.deepStrictEqual(gone, { _tag: "Gone", savedAs: "/p/skills/mine/notes" })

        // Its author followed it, and the editor of the skill takes it up again.
        const moved = yield* sessionOf(session)
        assert.strictEqual(moved.cwd, target)
        assert.strictEqual(moved.origin?.label, "/notes")
        assert.strictEqual(moved.origin?.href, "/p/skills/mine/notes")
        const again = yield* skills.OpenSkillDock({
          draft: null,
          skill: { place: MINE, folder: "notes" },
        })
        assert.strictEqual(again.session, session)
      }),
    )

    it.effect("from a starting point, keeps its scripts executable through the move", () =>
      Effect.gen(function* () {
        const skills = yield* skillsClient
        const { id } = yield* skills.CreateSkillDraft(newOf({ start: "with-script" }))
        const opened = yield* first(skills.WatchSkillDraft({ id }), (s) => s._tag === "Draft")
        assert(opened._tag === "Draft")
        assert.strictEqual(opened.draft.start, "with-script")
        const script = opened.draft.files.find(
          (one) => one.kind === "file" && one.path.startsWith("scripts/"),
        )
        assert.isDefined(script)
        if (script === undefined) return
        const saved = yield* skills.PromoteSkillDraft({
          id,
          place: MINE,
          draft: {
            _tag: "Form",
            folder: "runner",
            fields: { ...opened.draft.fields, name: "runner" },
            body: opened.draft.body,
          },
        })
        const mode = statSync(join(world.skills, saved.summary.folder, script.path)).mode
        assert.strictEqual(mode & 0o111, 0o111)
      }),
    )

    it.effect("Create with Claude opens its author in the draft with the message I set", () =>
      Effect.gen(function* () {
        const skills = yield* skillsClient
        const core = yield* coreClient
        const { id } = yield* skills.CreateSkillDraft({
          ...newOf(),
          author: { name: "daily", description: "Sums up my day." },
        })
        const opened = yield* first(skills.WatchSkillDraft({ id }), (s) => s._tag === "Draft")
        assert(opened._tag === "Draft")
        assert.strictEqual(opened.draft.fields.name, "daily")
        assert.strictEqual(opened.draft.fields.description, "Sums up my day.")
        const { session } = yield* skills.OpenSkillDock({ draft: id, skill: null })
        const sent = yield* first(core.WatchSession({ id: session }), (entry) =>
          Boolean(entry.event._tag === "UserMessage"),
        )
        assert.strictEqual(
          "text" in sent.event ? sent.event.text : null,
          renderAuthorPrompt(AUTHOR_PROMPT_DEFAULT, "daily", "Sums up my day."),
        )
        yield* skills.DiscardSkillDraft({ id })
        const gone = yield* first(skills.WatchSkillDraft({ id }), (s) => s._tag === "Gone")
        assert.deepStrictEqual(gone, { _tag: "Gone", savedAs: null })
      }),
    )

    it.effect("its docked author runs in the mode of the plugin's settings", () =>
      Effect.gen(function* () {
        const skills = yield* skillsClient
        const core = yield* coreClient
        yield* core.SetPluginSettings({ plugin: "skills", values: { authorMode: "acceptEdits" } })
        const { id } = yield* skills.CreateSkillDraft(newOf())
        const { session } = yield* skills.OpenSkillDock({ draft: id, skill: null, fresh: true })
        assert.strictEqual((yield* sessionOf(session)).permissionMode, "acceptEdits")
        yield* core.SetPluginSettings({ plugin: "skills", values: { authorMode: "default" } })
        yield* skills.DiscardSkillDraft({ id })
      }),
    )

    it.effect("a rename moves its docked author, a deletion leaves it", () =>
      Effect.gen(function* () {
        const skills = yield* skillsClient
        writeTree(world.skills, { "briefing/SKILL.md": skillText("description: My briefing.") })
        yield* skills.RefreshSkills()
        const detail = yield* skills.ListSkill({ place: MINE, folder: "briefing" })
        const { session } = yield* skills.OpenSkillDock({
          draft: null,
          skill: { place: MINE, folder: "briefing" },
        })
        const saved = yield* skills.SaveSkill({
          place: MINE,
          previous: "briefing",
          draft: form("morning-briefing", "My briefing.", detail.body),
          base: detail.digest,
        })
        assert.strictEqual(saved.summary.folder, "morning-briefing")
        const moved = yield* sessionOf(session)
        assert.strictEqual(moved.cwd, join(world.skills, "morning-briefing"))
        assert.strictEqual(moved.origin?.label, "/morning-briefing")
        assert.strictEqual(moved.origin?.href, "/p/skills/mine/morning-briefing")
        yield* skills.DeleteSkill({
          place: MINE,
          folder: "morning-briefing",
          base: saved.digest,
        })
        assert.strictEqual((yield* sessionOf(session)).origin?.label, "/morning-briefing")
      }),
    )

    it.effect("neither moves nor deletes the folder Claude writes in", () =>
      Effect.gen(function* () {
        const skills = yield* skillsClient
        const core = yield* coreClient
        writeTree(world.skills, { "busy/SKILL.md": skillText("description: Being written.") })
        yield* skills.RefreshSkills()
        const { digest } = yield* skills.ListSkill({ place: MINE, folder: "busy" })
        const { session } = yield* skills.OpenSkillDock({
          draft: null,
          skill: { place: MINE, folder: "busy" },
        })
        // Its author asks me a question: its turn waits for my answer.
        yield* core.SendToSession({ id: session, text: "I want to create the skill, please." })
        yield* first(core.WatchSessions(), (all) =>
          all.some((one) => one.id === session && one.status === "waiting"),
        )
        assert.strictEqual(
          yield* refusal(
            skills.SaveSkill({
              place: MINE,
              previous: "busy",
              draft: form("calm", "Being written.", ""),
              base: digest,
            }),
          ),
          "skills.refused.authorBusy",
        )
        assert.strictEqual(
          yield* refusal(skills.DeleteSkill({ place: MINE, folder: "busy", base: digest })),
          "skills.refused.authorBusy",
        )
        assert.isTrue(existsSync(join(world.skills, "busy", "SKILL.md")))
      }),
    )

    it.effect("the dock of a skill writes in its folder; a plugin's has none", () =>
      Effect.gen(function* () {
        const skills = yield* skillsClient
        const { session } = yield* skills.OpenSkillDock({
          draft: null,
          skill: { place: MINE, folder: "standup" },
        })
        const made = yield* sessionOf(session)
        assert.strictEqual(made.cwd, join(world.skills, "standup"))
        assert.strictEqual(made.origin?.label, "/standup")
        assert.strictEqual(
          yield* refusal(
            skills.OpenSkillDock({
              draft: null,
              skill: { place: { _tag: "Plugin", plugin: "agent" }, folder: "x" },
            }),
          ),
          "skills.refused.notFound",
        )
      }),
    )
  })
})
