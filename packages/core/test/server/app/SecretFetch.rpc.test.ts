import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import {
  Allow,
  type CatalogSnapshot,
  Deny,
  literal,
  ME_GRANT,
  NO_CHOICES,
  type PermissionRequest,
  plan,
  type Run,
  type SecretUse,
  UNTRUSTED_NOTICE,
  type Wait,
} from "@daive/sdk/contracts"
import type { ActionKind, RunScope, SecretFetch, SecretFetched } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Exit, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Launcher } from "../../../src/server/runs/index.ts"
import { Keeper } from "../../../src/server/secrets/index.ts"
import { coreClient, HeldSessions, saveSecret, TestApp } from "../../../src/testing/index.ts"
import { first } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git on a real repository: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

const VALUE = "acme-value-0123456789"
const HEADERS = { authorization: "Bearer {{ACME_TOKEN}}" }

interface Received {
  readonly line: string
  readonly authorization: string | undefined
  readonly body: string
}

/** A service that wants the secret, and says it back as a careless one would. */
const service = Effect.gen(function* () {
  const received: Array<Received> = []
  const server = createServer((request, response) => {
    const chunks: Array<Buffer> = []
    request.on("data", (chunk: Buffer) => chunks.push(chunk))
    request.on("end", () => {
      received.push({
        line: `${request.method} ${request.url}`,
        authorization: request.headers.authorization,
        body: Buffer.concat(chunks).toString("utf8"),
      })
      response.end(`you said ${request.headers.authorization}`)
    })
  })
  yield* Effect.acquireRelease(
    Effect.promise(() => new Promise<void>((done) => server.listen(0, "127.0.0.1", done))),
    () => Effect.promise(() => new Promise((done) => server.close(done))),
  )
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, received }
})

type Service = Effect.Success<typeof service>

const withApp = <A, E, R>(
  test: (
    given: Service & { readonly workspace: string; readonly folder: string },
  ) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-secret-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
    yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    const served = yield* service
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const { id } = yield* client.AddWorkspace({ path: "~/api" })
      yield* saveSecret({ owner: "mine", name: "ACME_TOKEN", value: VALUE })
      return yield* test({ ...served, workspace: id, folder: `${home}/user-home/api` })
    }).pipe(Effect.provide(TestApp({ home })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const USE: SecretUse = {
  user: "script:deploy",
  digest: "d1",
  secrets: ["ACME_TOKEN"],
  writes: [],
}

/** Launches a run whose body is `body`, by nobody's hand, or by mine as a dry run. */
const launched = (
  workspace: string,
  body: (scope: RunScope) => Effect.Effect<unknown>,
  dry = false,
) =>
  Effect.gen(function* () {
    const kind: ActionKind = {
      kind: "probe",
      label: literal("Probe"),
      definitions: Stream.concat(
        Stream.make([
          {
            name: "go",
            label: literal("Go"),
            description: literal("Go"),
            inputs: [],
            outputs: [],
            bindings: [{ kind: "workspace" }],
            effects: "external",
            issues: [],
          },
        ]),
        Stream.never,
      ),
      dryRuns: true,
      start: (scope) => Effect.asVoid(body(scope)),
    }
    yield* (yield* Catalog).registerActionKind("probe", kind)
    const client = yield* coreClient
    const snapshot = yield* first(client.WatchCatalog(), (all: CatalogSnapshot) =>
      all.launchables.some((one) => one.subject.kind === "probe"),
    )
    const target = { kind: "workspace", id: workspace }
    if (!dry) {
      return yield* (yield* Launcher).launchByTrigger("probe", {
        trigger: "test",
        subject: { kind: "probe", name: "go" },
        targets: [target],
      })
    }
    const launchable = snapshot.launchables.find((one) => one.subject.kind === "probe")
    if (launchable === undefined) return yield* Effect.die("no probe")
    const found = yield* client.ListTargets({ refs: [target] })
    const planned = plan({
      launchable,
      targets: found.flatMap((it) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces: yield* first(client.WatchWorkspaces()),
      reads: {},
      choices: NO_CHOICES,
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    return (yield* client.Launch({ request: { ...planned.request, shadow: true } })).run
  })

const runWhen = (id: string, when: (run: Run) => boolean) =>
  Effect.flatMap(coreClient, (client) => first(client.WatchRun({ id }), when)).pipe(
    Effect.timeout("15 seconds"),
  )
const ended = (run: Run) => run.status === "succeeded" || run.status === "failed"
const confirmOf = (run: Run): Extract<Wait, { _tag: "Confirm" }> | undefined =>
  run.waits.find((one) => one._tag === "Confirm")

/** Says yes or no to the next card of the run `id`, which it gives. */
const answerCard = (id: string, allow: boolean) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const card = confirmOf(yield* runWhen(id, (run) => confirmOf(run) !== undefined))
    if (card === undefined) return yield* Effect.die("no card")
    yield* client.AnswerWait({ run: id, wait: card.id, answer: { _tag: "Confirm", allow } })
    // Gone once answered: the next card is another.
    yield* runWhen(id, (run) => confirmOf(run)?.id !== card.id)
    return card.preview
  })

const logOf = (id: string) =>
  Effect.flatMap(coreClient, (client) =>
    client.WatchRunLog({ id, from: 0 }).pipe(
      Stream.map((chunk) => chunk.text),
      Stream.take(1),
      Stream.runCollect,
      Effect.map((all) => [...all].join("")),
      Effect.timeout("10 seconds"),
    ),
  )

const request = (method: string, url: string, body: string | null = null): SecretFetch => ({
  use: USE,
  method,
  url,
  headers: HEADERS,
  body: body === null ? null : new TextEncoder().encode(body),
})

const textOf = (answer: SecretFetched) => new TextDecoder().decode(answer.body)

describe("a request that names a secret, made by a run", () => {
  it.live("asks once for the reads of code I have not approved, and never gives the value", () =>
    withApp(({ url, received, workspace }) =>
      Effect.gen(function* () {
        const said: Array<SecretFetched> = []
        const run = yield* launched(workspace, (scope) =>
          Effect.gen(function* () {
            said.push(yield* scope.fetch(request("GET", `${url}/a`)))
            said.push(yield* scope.fetch(request("GET", `${url}/b`)))
          }).pipe(Effect.orDie),
        )
        const card = yield* answerCard(run.id, true)
        assert.include(JSON.stringify(card), "Bearer {{ACME_TOKEN}}")
        const done = yield* runWhen(run.id, ended)
        assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
        assert.isTrue(done.readOutside)
        assert.deepStrictEqual(
          received.map((one) => [one.line, one.authorization]),
          [
            ["GET /a", `Bearer ${VALUE}`],
            ["GET /b", `Bearer ${VALUE}`],
          ],
        )
        for (const answer of said) {
          assert.strictEqual(answer.status, 200)
          assert.notInclude(textOf(answer), VALUE)
        }
        assert.notInclude(JSON.stringify([card, done]), VALUE)
        // What it asked waits for me on the vault's page.
        const vault = yield* (yield* Keeper).state
        assert.deepStrictEqual(vault.asked, [USE])
      }),
    ),
  )

  it.live("lets what I approved leave without a card, and asks for any other write", () =>
    withApp(({ url, received, workspace }) =>
      Effect.gen(function* () {
        const { theatre } = yield* Keeper
        const use = { ...USE, writes: [`POST ${url}/deploys`] }
        yield* theatre?.approveUse(use) ?? Effect.die("not a test's vault")
        const run = yield* launched(workspace, (scope) =>
          Effect.gen(function* () {
            yield* scope.fetch({ ...request("GET", `${url}/a`), use })
            yield* scope.fetch({ ...request("POST", `${url}/deploys?dry=1`, "{}"), use })
            const no = yield* Effect.exit(
              scope.fetch({ ...request("DELETE", `${url}/deploys`), use }),
            )
            assert.isTrue(Exit.isFailure(no))
            // A trial of the very same code: what I approved does not count for its writes.
            yield* scope.fetch({
              ...request("POST", `${url}/deploys`, "trial"),
              use,
              everyWriteAsks: true,
            })
          }).pipe(Effect.orDie),
        )
        yield* answerCard(run.id, false)
        const trial = yield* answerCard(run.id, true)
        assert.strictEqual(trial.text, "trial")
        const done = yield* runWhen(run.id, ended)
        assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
        assert.deepStrictEqual(
          received.map((one) => [one.line, one.body]),
          [
            ["GET /a", ""],
            ["POST /deploys?dry=1", "{}"],
            ["POST /deploys", "trial"],
          ],
        )
        const log = yield* logOf(run.id)
        assert.include(log, `[daive] write POST ${url}/deploys: approved beforehand`)
        assert.include(log, `[daive] write POST ${url}/deploys: confirmed`)
        assert.notInclude(log, "DELETE")
        assert.notInclude(log, "dry=1")
      }),
    ),
  )

  it.live("holds a write in a dry run, and refuses a secret the code does not declare", () =>
    withApp(({ url, received, workspace }) =>
      Effect.gen(function* () {
        const reasons: Array<string> = []
        const run = yield* launched(
          workspace,
          (scope) =>
            Effect.gen(function* () {
              const held = yield* scope.fetch(request("POST", `${url}/deploys`, "x"))
              assert.isFalse(held.sent)
              for (const wrong of [
                { ...request("GET", url), use: { ...USE, secrets: [] } },
                { ...request("GET", url), headers: { accept: "text/plain" } },
                { ...request("GET", "https://elsewhere.example.com/") },
              ]) {
                yield* scope
                  .fetch(wrong)
                  .pipe(
                    Effect.catchTag("OperationFailed", ({ reason }) =>
                      Effect.sync(() => void reasons.push(reason)),
                    ),
                  )
              }
            }).pipe(Effect.orDie),
          true,
        )
        const done = yield* runWhen(run.id, ended)
        assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
        assert.deepStrictEqual(received, [])
        assert.include(reasons[0], "does not declare the secret ACME_TOKEN")
        assert.include(reasons[1], "names no secret")
        assert.include(reasons[2], "https://elsewhere.example.com")
        const client = yield* coreClient
        const held = yield* first(
          client.WatchWouldDos({ run: run.id }),
          (it) => it.items.length > 0,
        )
        assert.strictEqual(held.items[0]?.name, "core.secret_request")
        assert.strictEqual(held.items[0]?.preview?.text, "x")
      }),
    ),
  )
})

/** Claude's call of the core's tool `name` with `input`; what it reads back. */
const called = (id: string, name: string, input: unknown, turn: number) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    yield* client.SendToSession({ id, text: `call ${name} ${JSON.stringify(input)}` })
    let finished = 0
    const entries = yield* client.WatchSession({ id }).pipe(
      Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++finished === turn),
      Stream.runCollect,
      Effect.timeout("15 seconds"),
    )
    const last = [...entries].findLast(({ event }) => event._tag === "ToolResult")?.event
    return last?._tag === "ToolResult" ? last : yield* Effect.die("no tool result")
  })

/** The card the session `id` waits on, answered. */
const answerRequest = (id: string, allow: boolean) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const held = yield* HeldSessions
    const sessions = yield* first(held.changes, (all) =>
      all.some((one) => one.id === id && one.pending.length > 0),
    ).pipe(Effect.timeout("15 seconds"))
    const card: PermissionRequest | undefined = sessions.find((one) => one.id === id)?.pending[0]
    if (card === undefined) return yield* Effect.die("no card")
    yield* client.AnswerPermission({
      id,
      requestId: card.id,
      decision: allow ? new Allow({}) : new Deny({ reason: "No." }),
    })
    return card
  })

describe("a request that names a secret, made by Claude", () => {
  it.live("lists what I ticked for Claude, reads without a card and asks at every write", () =>
    withApp(({ url, received, folder }) =>
      Effect.gen(function* () {
        yield* saveSecret({ owner: "mine", name: "FOR_CLAUDE", value: VALUE, claude: true })
        const { id } = yield* (yield* HeldSessions).create({ grant: ME_GRANT, cwd: folder })
        const listed = yield* called(id, "core_list_secrets", {}, 1)
        assert.include(listed.text, "FOR_CLAUDE")
        assert.notInclude(listed.text, "ACME_TOKEN")

        const headers = { authorization: "Bearer {{FOR_CLAUDE}}" }
        const read = yield* called(id, "core_read_with_secret", { url: `${url}/a`, headers }, 2)
        assert.isFalse(read.isError)
        assert.include(read.text, UNTRUSTED_NOTICE.slice(0, 20))
        assert.notInclude(read.text, VALUE)
        const other = yield* called(
          id,
          "core_read_with_secret",
          { url: `${url}/a`, headers: HEADERS },
          3,
        )
        assert.isTrue(other.isError)
        assert.include(other.text, "not for Claude")

        const [written, card] = yield* Effect.all(
          [
            called(
              id,
              "core_write_with_secret",
              { method: "POST", url: `${url}/b`, headers, body: "hi" },
              4,
            ),
            answerRequest(id, true),
          ],
          { concurrency: 2 },
        )
        assert.isFalse(written.isError)
        assert.include(JSON.stringify(card), "Bearer {{FOR_CLAUDE}}")
        assert.notInclude(JSON.stringify(card), VALUE)
        assert.deepStrictEqual(
          received.map((one) => [one.line, one.authorization]),
          [
            ["GET /a", `Bearer ${VALUE}`],
            ["POST /b", `Bearer ${VALUE}`],
          ],
        )
      }),
    ),
  )

  it.live("asks for a read of a secret that always asks, and sends no write nobody is behind", () =>
    withApp(({ url, received, folder }) =>
      Effect.gen(function* () {
        yield* saveSecret({ owner: "mine", name: "CAREFUL", value: VALUE, claude: true, ask: true })
        const headers = { authorization: "Bearer {{CAREFUL}}" }
        const held = yield* HeldSessions
        const mine = yield* held.create({ grant: ME_GRANT, cwd: folder })
        const [no] = yield* Effect.all(
          [
            called(mine.id, "core_read_with_secret", { url, headers }, 1),
            answerRequest(mine.id, false),
          ],
          { concurrency: 2 },
        )
        assert.isTrue(no.isError)
        const alone = yield* held.create({
          grant: { ...ME_GRANT, behind: "nobody", gesture: false },
          cwd: folder,
        })
        const write = yield* called(
          alone.id,
          "core_write_with_secret",
          { method: "POST", url, headers },
          1,
        )
        assert.isTrue(write.isError)
        assert.deepStrictEqual(received, [])
      }),
    ),
  )
})
