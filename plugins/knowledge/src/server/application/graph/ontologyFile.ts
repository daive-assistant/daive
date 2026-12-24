import { issueOf, Refused } from "@daive/sdk/contracts"
import {
  type AuthoredFile,
  type AuthoredFilesAtEnv,
  type AuthoredFolder,
  makeAuthoredFiles,
  type PluginContext,
} from "@daive/sdk/server"
import { Effect, Path, Semaphore, Stream } from "effect"
import { KnowledgeMessages as M } from "../../../messages.ts"
import {
  ONTOLOGY_VERSION,
  Ontology,
  type OntologyState,
  ontologyIssues,
} from "../../../shared/index.ts"
import type { OntologyFile } from "../../ports.ts"

/** The one file read of the folder: `<project>/knowledge/ontology.json`. */
const NAME = "ontology"

const readState = ({ value, file, digest }: AuthoredFile<Ontology>): OntologyState => ({
  document: value,
  issues: ontologyIssues(value),
  digest,
  file,
})

/**
 * The ontology of the project, its file the truth: read again as soon as it changes, by my hand or
 * a `git pull`. One that does not read is said, with why, and never written over.
 */
export const makeOntologyFile: Effect.Effect<
  OntologyFile,
  never,
  PluginContext | AuthoredFilesAtEnv
> = Effect.gen(function* () {
  const path = yield* Path.Path
  const files = yield* makeAuthoredFiles({
    schema: Ontology,
    version: ONTOLOGY_VERSION,
    id: /^ontology$/,
  })
  const saving = yield* Semaphore.make(1)

  const stateOf = (folder: AuthoredFolder<Ontology>): OntologyState => {
    const found = folder.files.find(({ id }) => id === NAME)
    if (found !== undefined) return readState(found)
    const unreadable = folder.unreadable.find(({ id }) => id === NAME)
    return {
      document: null,
      issues:
        unreadable === undefined
          ? []
          : [issueOf(M.text("ontology.unreadable", { reason: unreadable.reason }))],
      digest: null,
      file: path.join(files.folder, `${NAME}.json`),
    }
  }

  const now = Effect.map(files.current, stateOf)

  return {
    changes: files.changes.pipe(
      Stream.map(stateOf),
      Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
    ),
    now,
    usable: Effect.suspend(() => {
      const { document, issues } = stateOf(files.peek())
      return document !== null && issues.length === 0
        ? Effect.succeed(document)
        : Effect.fail(
            issues.length === 0
              ? new Refused({ message: M.text("ontology.none") })
              : new Refused({ message: M.text("ontology.invalid"), issues }),
          )
    }),
    save: Effect.fn("knowledge.OntologyFile.save")(function* (
      document: Ontology,
      base: string | null,
    ) {
      const issues = ontologyIssues(document)
      if (issues.length > 0) {
        return yield* new Refused({ message: M.text("ontology.invalid"), issues })
      }
      const before = yield* now
      if (before.digest !== base) {
        return yield* new Refused({ message: M.text("ontology.changed") })
      }
      if (before.document !== null && before.document.base !== document.base) {
        return yield* new Refused({ message: M.text("ontology.otherBase") })
      }
      return yield* files.write(NAME, document).pipe(
        Effect.map(readState),
        Effect.mapError(
          ({ detail }) => new Refused({ message: M.text("ontology.notSaved", { reason: detail }) }),
        ),
      )
    }, saving.withPermit),
  }
})
