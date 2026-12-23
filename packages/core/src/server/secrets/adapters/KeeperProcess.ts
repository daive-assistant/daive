import { NO_VAULT, SecretRefused, type SecretUse, VaultState } from "@daive/sdk/contracts"
import { Effect, Layer, Redacted, Schedule, Schema, Stream, SubscriptionRef } from "effect"
import {
  type BrokeredAnswer,
  type BrokeredRequest,
  ENVELOPE_HEADER,
  fromEnvelope,
  SERVER_PATHS,
  toEnvelope,
  type Verdict,
} from "../../../keeper/index.ts"
import { Keeper } from "../ports/Keeper.ts"

/** Where the keeper of this run listens, and what the server proves itself with. */
export interface KeeperDoor {
  readonly port: number
  readonly key: Redacted.Redacted<string>
}

const decodeState = Schema.decodeUnknownEffect(Schema.fromJsonString(VaultState))
const decodeRefusal = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      ...SecretRefused.fields,
    }).mapFields(({ _tag, ...fields }) => fields),
  ),
)

const unreachable = new SecretRefused({ code: "locked" })

/** The keeper went while it had a request to send: nobody knows whether the service got it. */
const cut = new SecretRefused({ code: "network", detail: "cut", left: true })

/** Whether nothing listened at all: what was asked of the keeper never reached it. */
const neverReached = (error: unknown): boolean => {
  const cause = error instanceof Error ? error.cause : undefined
  return cause instanceof Error && "code" in cause && cause.code === "ECONNREFUSED"
}

/**
 * The keeper of the real app, a process the `daive` command started beside this one. Gone, the
 * vault is `absent` until it listens again, locked: nothing that needs a secret leaves meanwhile.
 */
const layer = (door: KeeperDoor): Layer.Layer<Keeper> =>
  Layer.effect(
    Keeper,
    Effect.gen(function* () {
      const held = yield* SubscriptionRef.make<VaultState>(NO_VAULT)

      /** `lost`: what to say when the keeper goes once it was reached. */
      const ask = (
        path: string,
        envelope: unknown,
        body: Uint8Array | null = null,
        lost: SecretRefused = unreachable,
      ) =>
        Effect.gen(function* () {
          const response = yield* Effect.tryPromise({
            try: (signal) =>
              fetch(`http://127.0.0.1:${door.port}${path}`, {
                method: "POST",
                headers: {
                  authorization: `Bearer ${Redacted.value(door.key)}`,
                  [ENVELOPE_HEADER]: toEnvelope(envelope),
                },
                ...(body === null ? {} : { body: body as Uint8Array<ArrayBuffer> }),
                signal,
              }),
            catch: (error) => (neverReached(error) ? unreachable : lost),
          })
          if (response.ok) return response
          const said = yield* Effect.tryPromise({ try: () => response.text(), catch: () => lost })
          const refusal = yield* Effect.mapError(decodeRefusal(said), () => unreachable)
          return yield* new SecretRefused(refusal)
        })
      const jsonOf = (response: Response) =>
        Effect.tryPromise({
          try: () => response.json() as Promise<unknown>,
          catch: () => unreachable,
        })

      // Followed for as long as the server lives. A keeper that stopped tells nothing: absent.
      const follow = Stream.unwrap(
        Effect.map(ask(SERVER_PATHS.state, null), (response) =>
          response.body === null
            ? Stream.empty
            : Stream.fromReadableStream({
                evaluate: () => response.body as ReadableStream<Uint8Array>,
                onError: () => unreachable,
              }),
        ),
      ).pipe(
        Stream.decodeText(),
        Stream.splitLines,
        Stream.runForEach((line) =>
          Effect.flatMap(Effect.orDie(decodeState(line)), (state) =>
            SubscriptionRef.set(held, state),
          ),
        ),
        Effect.ignore,
        Effect.andThen(SubscriptionRef.set(held, NO_VAULT)),
      )
      yield* Effect.forkScoped(Effect.repeat(follow, Schedule.spaced("1 second")))

      return Keeper.of({
        changes: SubscriptionRef.changes(held),
        state: SubscriptionRef.get(held),
        judge: Effect.fn("secrets.Keeper.judge")(function* (request: BrokeredRequest) {
          const said = yield* jsonOf(yield* ask(SERVER_PATHS.judge, request))
          return (said as { readonly verdict: Verdict }).verdict
        }),
        send: Effect.fn("secrets.Keeper.send")(function* (
          request: BrokeredRequest,
          body: Uint8Array | null,
        ) {
          const response = yield* ask(SERVER_PATHS.send, request, body, cut)
          const read = yield* Effect.tryPromise({
            try: () => response.arrayBuffer(),
            catch: () => cut,
          })
          const { status, headers } = fromEnvelope(
            response.headers.get(ENVELOPE_HEADER) ?? "",
          ) as BrokeredAnswer
          return { status, headers, body: new Uint8Array(read) }
        }),
        requestUse: Effect.fn("secrets.Keeper.requestUse")(function* (use: SecretUse) {
          yield* ask(SERVER_PATHS.use, use)
        }),
        testBridge: Effect.fn("secrets.Keeper.testBridge")(function* (id: string) {
          const said = yield* jsonOf(yield* ask(SERVER_PATHS.test, { id }))
          return (said as { readonly problem: VaultState["bridges"][number]["problem"] }).problem
        }),
        lock: Effect.asVoid(ask(SERVER_PATHS.lock, null)).pipe(
          Effect.withSpan("secrets.Keeper.lock"),
        ),
        theatre: null,
      })
    }),
  )

/** No keeper beside this server (it was started without the `daive` command): no secret at all. */
const none: Layer.Layer<Keeper> = Layer.succeed(
  Keeper,
  Keeper.of({
    changes: Stream.make(NO_VAULT),
    state: Effect.succeed(NO_VAULT),
    judge: Effect.fn("secrets.Keeper.judge")(() => Effect.fail(unreachable)),
    send: Effect.fn("secrets.Keeper.send")(() => Effect.fail(unreachable)),
    requestUse: Effect.fn("secrets.Keeper.requestUse")(() => Effect.fail(unreachable)),
    testBridge: Effect.fn("secrets.Keeper.testBridge")(() => Effect.fail(unreachable)),
    lock: Effect.void.pipe(Effect.withSpan("secrets.Keeper.lock")),
    theatre: null,
  }),
)

export const KeeperProcess = { layer, none }
