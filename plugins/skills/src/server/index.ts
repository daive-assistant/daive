import { Refused } from "@daive/sdk/contracts"
import { defineServerPlugin } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { SkillsMessages } from "../messages.ts"
import { SkillsPlugin } from "../shared/plugin.ts"
import { SkillsRpcs } from "../shared/rpcs.ts"
import type { SkillPlace } from "../shared/skill.ts"
import { SkillAgent } from "./application/SkillAgent.ts"
import { SkillAuthor } from "./application/SkillAuthor.ts"
import { draftRoute, SkillDrafts, skillRoute } from "./application/SkillDrafts.ts"
import { SkillFiles } from "./application/SkillFiles.ts"
import { findIndexed, SkillIndex } from "./application/SkillIndex.ts"

export { SkillAgent } from "./application/SkillAgent.ts"
export { SkillAuthor } from "./application/SkillAuthor.ts"
export { SkillDrafts } from "./application/SkillDrafts.ts"
export { SkillFiles } from "./application/SkillFiles.ts"
export { SkillIndex } from "./application/SkillIndex.ts"

/** The RPCs: a hand over to the services. */
const Handlers = SkillsRpcs.toLayer(
  Effect.gen(function* () {
    const index = yield* SkillIndex
    const files = yield* SkillFiles
    const author = yield* SkillAuthor
    const agent = yield* SkillAgent
    const drafts = yield* SkillDrafts

    /** The docked author of a draft, or of a skill I may write. */
    const openDock = Effect.fn("skills.dock.open")(function* (input: {
      readonly draft: string | null
      readonly skill: { readonly place: SkillPlace; readonly folder: string } | null
      readonly title?: string | undefined
      readonly fresh?: boolean | undefined
    }) {
      const options = { title: input.title, fresh: input.fresh }
      if (input.draft !== null) {
        const cwd = yield* drafts.drafts.folderOf(input.draft)
        return yield* author.dock({
          subject: { draft: input.draft },
          cwd,
          href: draftRoute(input.draft),
          ...options,
        })
      }
      const skill = input.skill
      const found =
        skill === null ? undefined : findIndexed(yield* index.current, skill.place, skill.folder)
      if (skill === null || found === undefined || !found.summary.writable) {
        return yield* new Refused({ message: SkillsMessages.text("refused.notFound") })
      }
      return yield* author.dock({
        subject: { skill: skill.folder },
        cwd: found.directory,
        href: skillRoute(skill.place, skill.folder),
        ...options,
      })
    })

    return SkillsRpcs.of({
      WatchSkills: () => index.changes,
      RefreshSkills: () => Effect.asVoid(index.refresh),
      ListSkill: ({ place, folder }) => files.read(place, folder),
      PreviewSkill: ({ original, draft }) => files.preview(original, draft),
      // A rename moves the skill's folder: its docked authors follow it.
      SaveSkill: (input) =>
        author.moving(
          { place: input.place, folder: input.previous },
          input.draft.folder,
          files.save(input),
        ),
      DeleteSkill: ({ place, folder, base }) =>
        author.moving({ place, folder }, null, files.remove(place, folder, base)),
      ListSkillFile: ({ place, folder, path }) => files.readFile(place, folder, path),
      SaveSkillFile: (input) => files.saveFile(input),
      ListSkillAuthor: () => Effect.map(author.prompt, (prompt) => ({ prompt })),
      ListSkillAgent: ({ place, folder }) => agent.preview(place, folder),
      CreateAgentFromSkill: ({ place, folder, base }) => agent.create(place, folder, base),
      WatchSkillDrafts: () => drafts.changes,
      CreateSkillDraft: (input) =>
        Effect.gen(function* () {
          const made = yield* drafts.create(input)
          if (input.author !== null) {
            // "Create with Claude": its author starts at once, on the person's own words.
            const opened = yield* openDock({
              draft: made.id,
              skill: null,
              // Named by the skill's name, as typed: the person's own words.
              title: `/${input.author.name.trim()}`,
              fresh: true,
            })
            yield* author.sendPrompt(opened.session, input.author.name, input.author.description)
          }
          return made
        }),
      WatchSkillDraft: ({ id }) => drafts.watch(id),
      WriteSkillDraft: ({ id, draft, base }) => drafts.write(id, draft, base),
      DiscardSkillDraft: ({ id }) => drafts.discard(id),
      PromoteSkillDraft: ({ id, place, draft }) => drafts.promote(id, place, draft),
      OpenSkillDock: (input) => openDock(input),
    })
  }),
)

/**
 * The server side of Skills: the index of every skill Claude Code finds for me, the only door that
 * writes one (`SkillFiles`), the drafts of new ones, Claude docked beside the editor, and the agent
 * made from one, kept by the Agents plugin.
 */
export default defineServerPlugin(SkillsPlugin, {
  layer: Handlers.pipe(
    Layer.provideMerge(SkillAgent.layer),
    Layer.provideMerge(SkillDrafts.layer),
    Layer.provideMerge(Layer.mergeAll(SkillFiles.layer, SkillAuthor.layer)),
    Layer.provideMerge(SkillIndex.layer),
  ),
})
