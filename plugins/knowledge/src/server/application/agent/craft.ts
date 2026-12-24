import { basename, dirname } from "node:path"
import { Refused } from "@daive/sdk/contracts"
import { Crafts } from "@daive/sdk/server"
import { Effect, FileSystem, type Scope } from "effect"
import { KnowledgeMessages as M } from "../../../messages.ts"
import { KnowledgePlugin, PLUGIN_ID } from "../../../shared/index.ts"
import type { Base, OntologyFile } from "../../ports.ts"
import type { English } from "./english.ts"
import { ONTOLOGY_REFERENCE } from "./reference.ts"

/** The one of its craft: a project has one ontology. */
const NAME = "ontology"

/** The project's ontology, given to Dave: its file, read again as soon as it changes. */
export const registerCraft = (parts: {
  readonly file: OntologyFile
  readonly base: Base
  readonly english: English
}): Effect.Effect<void, never, Crafts | FileSystem.FileSystem | Scope.Scope> =>
  Effect.gen(function* () {
    const { file, base, english } = parts
    const fs = yield* FileSystem.FileSystem
    const at = (yield* file.now).file
    yield* (yield* Crafts).register({
      name: NAME,
      description:
        "What the project's knowledge base holds: the types of things that matter and how they relate. One file for the project.",
      folder: dirname(at),
      files: basename(at),
      reference: Effect.succeed(ONTOLOGY_REFERENCE),
      tools: [KnowledgePlugin.tools.list_kinds.fullName],
      list: Effect.map(file.now, ({ digest, issues }) =>
        // Without a digest: no file, or one that does not read, which its issue says.
        digest === null && issues.length === 0
          ? []
          : [
              {
                name: NAME,
                label: basename(at),
                problems: english.issues(issues),
                route: `/p/${PLUGIN_ID}/ontology`,
              },
            ],
      ),
      check: () =>
        Effect.gen(function* () {
          const { document, issues } = yield* file.now
          if (document === null || issues.length > 0) return { noLongerFits: [] }
          const { misfits, unread } = yield* base.preview(document, [])
          return unread
            ? { base: "The base cannot be read now: what it holds was not compared." }
            : {
                noLongerFits: misfits.map(({ name, count, issue }) => ({
                  name,
                  count,
                  why: english.issues([issue])[0],
                })),
              }
        }),
      remove: () =>
        fs
          .remove(at)
          .pipe(
            Effect.mapError(
              ({ message }) =>
                new Refused({ message: M.text("agent.craft.notRemoved", { reason: message }) }),
            ),
          ),
    })
  })
