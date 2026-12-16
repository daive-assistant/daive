import type { Refused, SecretStatus } from "@daive/sdk/contracts"
import {
  Context,
  Effect,
  Layer,
  Option,
  Redacted,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { secretHint } from "../domain/secretHint.ts"
import { Vault } from "../ports/Vault.ts"

const UNSET: SecretStatus = { set: false, hint: null, updatedAt: null }

/** A secret as Daive holds it in memory: its status for the web, its value for its owner's code. */
interface Held {
  readonly owner: string
  readonly name: string
  readonly status: SecretStatus
  readonly value: Redacted.Redacted<string>
}

/** A secret's status, by owner and name: what the web may know of it. */
export interface SecretEntry {
  readonly owner: string
  readonly name: string
  readonly status: SecretStatus
}

/**
 * Secrets by owner (`core` or a plugin id) and name, over the `Vault` port. Write-only from the
 * web: what leaves here is a `SecretStatus` or, for the owner's own code, a `Redacted`.
 *
 * The vault is read once at start and after each change, so that statuses are known at once and
 * the `Redactor` is fed every value (`SecretsRedaction`, wired by the app).
 */
export class Secrets extends Context.Service<
  Secrets,
  {
    readonly get: (
      owner: string,
      name: string,
    ) => Effect.Effect<Option.Option<Redacted.Redacted<string>>>
    readonly set: (
      owner: string,
      name: string,
      value: Redacted.Redacted<string>,
    ) => Effect.Effect<SecretStatus, Refused>
    readonly clear: (owner: string, name: string) => Effect.Effect<void>
    /** The status of each of `owner`'s secrets, by name order. */
    readonly status: (owner: string) => Effect.Effect<ReadonlyArray<SecretStatus>>
    /** The status of each of `owner`'s secrets, by name. */
    readonly statuses: (owner: string) => Effect.Effect<Readonly<Record<string, SecretStatus>>>
    /** Every secret's status, never its value; now, then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<SecretEntry>>
    /** Every value held; now, then on every change. For the `Redactor` only. */
    readonly values: Stream.Stream<ReadonlyArray<Redacted.Redacted<string>>>
  }
>()("@daive/core/server/settings/Secrets") {
  /** The status of an unset secret. */
  static readonly unset = UNSET

  static readonly layer = Layer.effect(
    Secrets,
    Effect.gen(function* () {
      const vault = yield* Vault

      // A vault that cannot be read or written is a broken home, not a refusal of the person.
      const load = Effect.gen(function* () {
        const entries = yield* Effect.orDie(vault.list)
        const held = yield* Effect.forEach(entries, (entry) =>
          Effect.map(Effect.orDie(vault.read(entry.owner, entry.name)), (value) =>
            Option.map(
              value,
              (it): Held => ({
                owner: entry.owner,
                name: entry.name,
                value: it,
                status: {
                  set: true,
                  hint: secretHint(Redacted.value(it)),
                  updatedAt: entry.updatedAt,
                },
              }),
            ),
          ),
        )
        return held
          .flatMap((one) => (Option.isSome(one) ? [one.value] : []))
          .toSorted((a, b) => a.owner.localeCompare(b.owner) || a.name.localeCompare(b.name))
      })

      const index = yield* SubscriptionRef.make<ReadonlyArray<Held>>(yield* load)
      // One change at a time, so that the index follows the vault in the order of the writes.
      const writing = yield* Semaphore.make(1)
      const change = <A>(write: Effect.Effect<A>) =>
        writing.withPermits(1)(
          Effect.tap(write, () => Effect.flatMap(load, (held) => SubscriptionRef.set(index, held))),
        )

      const find = (owner: string, name: string) =>
        Effect.map(SubscriptionRef.get(index), (held) =>
          held.find((it) => it.owner === owner && it.name === name),
        )
      const ofOwner = (owner: string) =>
        Effect.map(SubscriptionRef.get(index), (held) => held.filter((it) => it.owner === owner))

      return Secrets.of({
        get: Effect.fn("settings.Secrets.get")(function* (owner: string, name: string) {
          return Option.fromNullishOr((yield* find(owner, name))?.value)
        }),
        set: Effect.fn("settings.Secrets.set")(function* (
          owner: string,
          name: string,
          value: Redacted.Redacted<string>,
        ) {
          yield* change(Effect.orDie(vault.write(owner, name, value)))
          return (yield* find(owner, name))?.status ?? UNSET
        }),
        clear: Effect.fn("settings.Secrets.clear")(function* (owner: string, name: string) {
          yield* change(Effect.orDie(vault.remove(owner, name)))
        }),
        status: Effect.fn("settings.Secrets.status")(function* (owner: string) {
          return (yield* ofOwner(owner)).map((it) => it.status)
        }),
        statuses: Effect.fn("settings.Secrets.statuses")(function* (owner: string) {
          const held = yield* ofOwner(owner)
          return Object.fromEntries(held.map((it) => [it.name, it.status])) as Readonly<
            Record<string, SecretStatus>
          >
        }),
        changes: Stream.map(SubscriptionRef.changes(index), (held) =>
          held.map(({ owner, name, status }) => ({ owner, name, status })),
        ),
        values: Stream.map(SubscriptionRef.changes(index), (held) => held.map((it) => it.value)),
      })
    }),
  )
}
