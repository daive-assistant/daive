import {
  fenceUntrusted,
  LIST_SECRETS_TOOL_NAME,
  ListSecretsParameters,
  MY_SECRETS,
  READ_WITH_SECRET_TOOL_NAME,
  ReadWithSecretParameters,
  type SecretRefused,
  SecretsMessages,
  secretRefusedText,
  vaultLinkOf,
  WRITE_WITH_SECRET_TOOL_NAME,
  WriteWithSecretParameters,
} from "@daive/sdk/contracts"
import { OperationFailed, sessionTool } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"
import { type BrokeredRequest, namesInHeaders } from "../../keeper/index.ts"
import { Keeper, refusedWords, requestCardOf } from "../secrets/index.ts"
import { ToolRegistry } from "../sessions/index.ts"

/** What the model reads of an answer's body, in characters: past it, cut and said so. */
const BODY_AT_MOST = 40_000

const local = (fullName: string) => fullName.slice("core_".length)

const NAMED = "Names of secrets: core_list_secrets. You never see a value, in no way."

interface Asked {
  readonly method: string
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
  readonly body: Uint8Array | null
}

/**
 * How Claude uses a secret of mine in a session without ever having it: it writes the request with
 * the secret's name, and the vault makes it. Only the secrets I ticked for Claude, toward the
 * addresses I accepted. A read leaves without a card, unless the secret says to always ask; a
 * write asks me at every call, on the request as written, and is refused in a session nobody is
 * behind. The answer is outside text.
 */
export const SecretTools = Layer.effectDiscard(
  Effect.gen(function* () {
    const registry = yield* ToolRegistry
    const keeper = yield* Keeper

    const told = (refused: SecretRefused) =>
      Effect.map(keeper.state, ({ page }) => {
        // What only I can change is changed on the vault's page: Claude tells me where.
        const mine = ["locked", "unknown-secret", "destination", "not-for-claude"]
        const link = page !== null && mine.includes(refused.code) ? ` ${vaultLinkOf(page)}` : ""
        return `${refusedWords(refused)}${link}`
      })
    const failed = <A>(effect: Effect.Effect<A, SecretRefused>) =>
      Effect.catch(effect, (refused) =>
        Effect.flatMap(told(refused), (message) => Effect.fail({ message })),
      )

    const requestOf = (asked: Asked, confirmed: boolean): BrokeredRequest => ({
      caller: { kind: "claude", confirmed },
      method: asked.method,
      url: asked.url,
      headers: asked.headers,
    })

    /** The card of a request, once the vault would let it leave: I never say yes for nothing. */
    const card = (asked: Asked) =>
      keeper.judge(requestOf(asked, false)).pipe(
        Effect.as(requestCardOf(asked)),
        Effect.catch((refused) =>
          Effect.flatMap(told(refused), (reason) =>
            Effect.fail(new OperationFailed({ message: secretRefusedText(refused), reason })),
          ),
        ),
      )

    const send = (asked: Asked, confirmed: boolean) =>
      Effect.gen(function* () {
        const answer = yield* failed(keeper.send(requestOf(asked, confirmed), asked.body))
        const text = new TextDecoder().decode(answer.body)
        const cut = text.length > BODY_AT_MOST
        return {
          status: answer.status,
          type: answer.headers["content-type"] ?? null,
          ...(cut ? { cut: `the first ${BODY_AT_MOST} characters of ${text.length}` } : {}),
          body: fenceUntrusted(cut ? text.slice(0, BODY_AT_MOST) : text, "outside"),
        }
      })

    yield* registry.register(
      "core",
      sessionTool({
        name: local(LIST_SECRETS_TOOL_NAME),
        label: SecretsMessages.text("tool.list"),
        description:
          "The secrets you may use, by name, and the addresses each may go to. Never a value: you name one in a header of core_read_with_secret or core_write_with_secret, and Daive's vault fills it in.",
        parameters: ListSecretsParameters,
        everywhere: true,
        trust: "own",
        handler: () =>
          Effect.map(keeper.state, (vault) =>
            vault.lock === "open"
              ? {
                  secrets: vault.secrets
                    .filter((one) => one.owner === MY_SECRETS && one.claude)
                    .map((one) => ({
                      name: one.name,
                      goesTo: one.destinations,
                      asksEachTime: one.ask,
                    })),
                }
              : {
                  secrets: [],
                  vault: "locked: only the person can open it",
                  ...(vault.page === null ? {} : { page: vault.page }),
                },
          ),
      }),
    )

    // The reads I said yes to: a card is drawn on the arguments the handler then gets.
    const shown = new WeakSet<object>()
    let always: ReadonlySet<string> = new Set()
    yield* keeper.changes.pipe(
      Stream.runForEach((vault) =>
        Effect.sync(() => {
          always = new Set(
            vault.secrets
              .filter((one) => one.owner === MY_SECRETS && one.ask)
              .map((one) => one.name),
          )
        }),
      ),
      Effect.forkScoped,
    )
    const readOf = (args: ReadWithSecretParameters): Asked => ({
      method: "GET",
      url: args.url,
      headers: args.headers,
      body: null,
    })

    yield* registry.register(
      "core",
      sessionTool({
        name: local(READ_WITH_SECRET_TOOL_NAME),
        label: SecretsMessages.text("tool.read"),
        description: `Make a GET request that needs a secret, without having it. ${NAMED}`,
        parameters: ReadWithSecretParameters,
        everywhere: true,
        trust: "outside",
        confirm: {
          when: (args) =>
            Effect.succeed(namesInHeaders(args.headers).some((name) => always.has(name))),
          preview: (args) =>
            Effect.tap(card(readOf(args)), () => Effect.sync(() => void shown.add(args))),
        },
        handler: (args) => send(readOf(args), shown.has(args)),
      }),
    )

    const writeOf = (args: WriteWithSecretParameters): Asked => ({
      method: args.method,
      url: args.url,
      headers: args.headers,
      body: args.body === undefined ? null : new TextEncoder().encode(args.body),
    })
    yield* registry.register(
      "core",
      sessionTool({
        name: local(WRITE_WITH_SECRET_TOOL_NAME),
        label: SecretsMessages.text("tool.write"),
        description: `Make a request that changes something and needs a secret, without having it. The person sees the exact request and says yes or no, every time. ${NAMED}`,
        parameters: WriteWithSecretParameters,
        everywhere: true,
        writes: true,
        trust: "outside",
        confirm: { preview: (args) => card(writeOf(args)) },
        // `writes`: the handler only runs after my yes to this very call.
        handler: (args) => send(writeOf(args), true),
      }),
    )
  }),
)
