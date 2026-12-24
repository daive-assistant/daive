import {
  type CatalogSnapshot,
  literal,
  type TargetKindInfo,
  TargetMissing,
  type TargetSnapshot,
  targetKey,
} from "@daive/sdk/contracts"
import {
  Catalog,
  type FileSpec,
  type JsonFile,
  PluginContext,
  PluginFiles,
  PluginSettings,
  RemoteError,
} from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { Effect, FileSystem, Layer, Schema, Stream, SubscriptionRef } from "effect"
import type { Neo4j } from "../../src/server/adapters/neo4j.ts"
import type { Embeddings } from "../../src/server/adapters/ollama.ts"
import { makeBase } from "../../src/server/application/graph/base.ts"
import type { Base, Changes, OntologyFile, Writing } from "../../src/server/ports.ts"
import type { Ontology, OntologyState } from "../../src/shared/index.ts"

/** The graph's side on a given Neo4j, everything around it held in memory and moved by the tests. */

export const ontologyOf = (base: string): Ontology => ({
  version: 1,
  base,
  types: [
    { name: "Service", description: "A program we run." },
    {
      name: "Pitfall",
      description: "Something that surprised me.",
      fields: [
        {
          name: "cost",
          label: literal("Cost"),
          type: { choice: ["low", "high"] },
          description: "What it cost",
          required: false,
        },
      ],
    },
    { name: "Issue", description: "An issue.", from: ["tracker.issue"] },
  ],
  relations: [
    {
      name: "AFFECTS",
      description: "Shows in it.",
      from: ["Pitfall", "Issue"],
      to: ["Service"],
    },
    { name: "FOUND_IN", description: "Learned from it.", from: ["Pitfall"], to: ["Issue"] },
  ],
})

export const issue = (id: string, more: Partial<TargetSnapshot> = {}): TargetSnapshot => ({
  ref: { kind: "tracker.issue", id },
  label: `ENG-${id}`,
  title: `Issue ${id}`,
  url: `https://tracker.example/${id}`,
  href: null,
  stages: [],
  name: `eng-${id}`,
  branch: null,
  values: { state: "Open", labels: ["pay"] },
  workspace: { _tag: "None", reason: literal("none") } as unknown as TargetSnapshot["workspace"],
  readAt: 0,
  ...more,
})

const ISSUE_KIND = {
  kind: "tracker.issue",
  label: literal("Issue"),
  plural: literal("Issues"),
  fields: [{ name: "title", type: "string", trust: "team", lazy: false, builtin: true }].map(
    (field) => ({ ...field, label: literal(field.name), description: field.name }),
  ),
} as unknown as TargetKindInfo

export const ME: Writing = { by: "me", session: null, source: null, trust: "own" }
export const claude = (session: string, more: Partial<Writing> = {}): Writing => ({
  by: "claude",
  session,
  source: "session:1",
  trust: "own",
  ...more,
})

const NO_CHANGE: Changes = { things: [], relations: [], summaries: [], targets: [], remove: [] }
export const changes = (some: Partial<Changes>): Changes => ({ ...NO_CHANGE, ...some })
export const newThing = (
  type: string,
  title: string,
  more: Partial<Changes["things"][number]> = {},
): Changes["things"][number] => ({
  id: null,
  as: null,
  type,
  title,
  text: null,
  summary: null,
  fields: {},
  quote: null,
  ...more,
})

/** Texts that share their first word are close; others have nothing in common. */
const vectorOf = (text: string): ReadonlyArray<number> => {
  const first = text.toLowerCase().split(/\s/)[0] ?? ""
  const axis = [...first].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 61, 7)
  return Array.from({ length: 61 }, (_, at) => (at === axis ? 1 : 0.001))
}

/** The plugin's files on the disk, as JSON: what a restart finds again. */
const diskFiles = (directory: string) =>
  Effect.map(FileSystem.FileSystem, (fs) =>
    PluginFiles.of({
      file: <A, I>(name: string, spec: FileSpec<A, I>) =>
        Effect.sync((): JsonFile<A> => {
          const path = `${directory}/${name}`
          const read = fs.readFileString(path).pipe(
            Effect.map((text) => Schema.decodeUnknownSync(spec.schema)(JSON.parse(text))),
            Effect.orElseSucceed(() => spec.empty),
          )
          const write = (value: A) =>
            Effect.orDie(
              Effect.andThen(
                fs.makeDirectory(path.slice(0, path.lastIndexOf("/")), { recursive: true }),
                fs.writeFileString(path, JSON.stringify(Schema.encodeSync(spec.schema)(value)), {
                  mode: spec.mode ?? 0o644,
                }),
              ),
            )
          return { path, read, write, update: (f) => Effect.map(read, f).pipe(Effect.tap(write)) }
        }),
      remove: (name) => Effect.ignore(fs.remove(`${directory}/${name}`)),
    }),
  )

export interface Connected {
  readonly url: string
  readonly user: string
  /** What stands for the password in the header. */
  readonly password: string
  /** Of the embeddings: made up from the first word of a text when there is none. */
  readonly embeddings?: { readonly service: Embeddings; readonly url: string }
}

const NOWHERE: Connected = { url: "http://127.0.0.1:1", user: "neo4j", password: "{{password}}" }

/** The graph of the base `key`, on `neo4j`. */
export const graphWorld = (
  key: string,
  neo4j: Effect.Effect<Neo4j>,
  connected: Connected = NOWHERE,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "knowledge-graph-" })
    const targets = new Map<string, TargetSnapshot>()
    /** What a target says once its plugin no longer lists it. */
    const gone = new Map<string, TargetSnapshot>()
    const world = {
      /** Whether Ollama answers. */
      embeds: true,
      password: true,
    }
    const ontology = yield* SubscriptionRef.make<OntologyState>({
      document: ontologyOf(key),
      issues: [],
      digest: "d",
      file: "ontology.json",
    })
    const catalog = yield* SubscriptionRef.make<CatalogSnapshot>({
      actionKinds: [],
      operations: [],
      functions: [],
      stores: [],
      tools: [],
      schemas: [],
      variables: [],
      unlisted: [],
      targetKinds: [ISSUE_KIND],
      launchables: [],
    })
    const down = new RemoteError({ reason: "unreachable", status: null, code: null })
    const made: Embeddings = connected.embeddings?.service ?? {
      of: (_, texts) => Effect.succeed(texts.map(vectorOf)),
      ready: () => Effect.succeed(true),
    }
    const embeddings: Embeddings = {
      of: (at, texts) => Effect.suspend(() => (world.embeds ? made.of(at, texts) : down)),
      ready: (at) => Effect.suspend(() => (world.embeds ? made.ready(at) : down)),
    }

    const file: OntologyFile = {
      changes: SubscriptionRef.changes(ontology),
      now: SubscriptionRef.get(ontology),
      usable: Effect.map(SubscriptionRef.get(ontology), ({ document }) => {
        if (document === null) throw new Error("no ontology")
        return document
      }),
      save: (document) =>
        Effect.gen(function* () {
          const next = { ...(yield* SubscriptionRef.get(ontology)), document }
          yield* SubscriptionRef.set(ontology, next)
          return next
        }),
    }

    const layer = Layer.mergeAll(
      Layer.effect(PluginFiles, diskFiles(directory)),
      Layer.mock(PluginContext, { dataDirectory: directory } as never),
      Layer.mock(PluginSettings, {
        read: () =>
          Effect.succeed({
            url: connected.url,
            database: "neo4j",
            user: connected.user,
            embeddingsUrl: connected.embeddings?.url ?? "http://127.0.0.1:1",
            embeddingsModel: "embeddinggemma",
            writesAlone: [],
            skipWorkspaces: [],
          }),
        secret: () =>
          Effect.sync(() =>
            world.password
              ? { _tag: "SecretHandle", name: "password", placeholder: connected.password }
              : null,
          ),
        changes: Stream.never,
        secretsChanges: Stream.never,
        registerCheck: () => Effect.void,
      } as never),
      Layer.mock(Catalog, {
        changes: SubscriptionRef.changes(catalog),
        targets: (kind) =>
          Effect.sync(() => [...targets.values()].filter(({ ref }) => ref.kind === kind)),
        resolve: (ref) =>
          Effect.suspend(() => {
            const found = targets.get(targetKey(ref)) ?? gone.get(targetKey(ref))
            return found === undefined
              ? Effect.fail(new TargetMissing({ ref, message: literal("gone") }))
              : Effect.succeed(found)
          }),
        parse: (text) =>
          Effect.sync(() =>
            [...targets.values()].filter(({ label, url }) =>
              [label, url].includes(text.split("/diffs")[0] ?? ""),
            ),
          ),
      }),
    )
    const publish = (...all: ReadonlyArray<TargetSnapshot>) => {
      for (const one of all) targets.set(targetKey(one.ref), one)
    }
    /** Started again, it finds what it kept: its files and the database. */
    const start = Effect.gen(function* () {
      return yield* makeBase({ neo4j: yield* neo4j, embeddings, file })
    }).pipe(Effect.provide(Layer.provideMerge(layer, NodeServices.layer)))
    const base: Base = yield* start
    return {
      base,
      start,
      file,
      world,
      targets,
      gone,
      publish,
      directory,
      ontology: ontologyOf(key),
    }
  }).pipe(Effect.provide(NodeServices.layer))
