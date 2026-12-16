import { Home, isolatedUserHome, type ScriptedHub } from "@daive/core/composition"
import {
  type CueInfo,
  cueArgsOf,
  Refused,
  type SandboxInfo,
  SandboxMessages,
  type SeedInfo,
} from "@daive/sdk/contracts"
import { literal, type Text } from "@daive/sdk/i18n"
import { type Cue, SandboxControl, type SandboxEnv } from "@daive/sdk/sandbox"
import { Cause, Context, Effect, FileSystem, Layer, Path, Schema } from "effect"
import { SANDBOX_FILE, SANDBOX_FILE_SPEC } from "./SandboxFile.ts"
import { SEED_PROFILES, type SeedProfile } from "./SandboxOptions.ts"
import type { LoadedSandboxPlugin } from "./SandboxPlugins.ts"

export interface SandboxWorldOptions {
  readonly plugins: ReadonlyArray<LoadedSandboxPlugin>
  readonly hub: ScriptedHub
  readonly pace: number
  /** The base of the seed this sandbox was started with: what a home not seeded yet gets. */
  readonly profile: SeedProfile
  /** Every seed a new sandbox can start from (`ListSandboxInfo`); the bases alone when absent. */
  readonly seeds?: ReadonlyArray<SeedInfo>
  /**
   * Starts the sandbox again on a new home seeded with `seed`, once this one has answered: the
   * launcher's, when it gave one; `null` refuses a restart.
   */
  readonly restart: ((seed: string) => Effect.Effect<void>) | null
}

/** How long after `RestartSandbox` answers the sandbox stops: its answer reaches the web first. */
const RESTART_AFTER_MS = 200

/** The form of a cue's arguments, when its schema is an object of properties (`cueArgsOf`). */
const argsOf = (cue: Cue<unknown>): Pick<CueInfo, "args"> => {
  if (cue.args === undefined) return {}
  const args = cueArgsOf(cue.args)
  return args === null ? {} : { args }
}

/** Each cue of `plugins`, with what the Devtools are told of it. */
export const cuesOf = (
  plugins: ReadonlyArray<LoadedSandboxPlugin>,
): ReadonlyArray<{ readonly info: CueInfo; readonly cue: Cue<unknown> }> =>
  plugins.flatMap(({ id, entry }) =>
    (entry.cues ?? []).map((cue) => ({
      cue: cue as Cue<unknown>,
      info: {
        id: `${id}/${cue.name}`,
        plugin: id,
        name: cue.name,
        description:
          typeof cue.description === "string" ? literal(cue.description) : cue.description,
        takesArgs: cue.args !== undefined,
        ...argsOf(cue as Cue<unknown>),
        ...(cue.routes === undefined ? {} : { routes: [...cue.routes] }),
      },
    })),
  )

/**
 * The world of a sandbox: what a cue may ask of the sandbox, the cues of the plugins' sandbox
 * entries (`Happen`), the pace of its scripted Claude Code, what the next session plays, and a
 * restart on another seed. Built under the app's extra routes, where every core service exists.
 */
export class SandboxWorld extends Context.Service<
  SandboxWorld,
  {
    readonly info: Effect.Effect<SandboxInfo>
    readonly cues: ReadonlyArray<CueInfo>
    /**
     * `<plugin>/<name>`, a plugin's cue by its name alone, or what a scripted session waits for:
     * a cue runs, then whatever session waits for its name goes on.
     */
    readonly happen: (cue: string, args: unknown) => Effect.Effect<void, Refused>
    /** The pace of the scripted Claude Code from its next step. */
    readonly setPace: (pace: number) => Effect.Effect<void>
    /** Starts the sandbox again on a new home seeded with `seed`, after answering. */
    readonly restart: (seed: string) => Effect.Effect<void, Refused>
    /**
     * The next session opened plays `conversation`; with `action`, the next session opened for
     * that action only, the others playing as they would.
     */
    readonly playConversation: (
      conversation: string,
      action?: string,
    ) => Effect.Effect<void, Refused>
    /** What a plugin's seed and cues are given. */
    readonly env: Context.Context<SandboxEnv>
  }
>()("@daive/sandbox/server/SandboxWorld") {
  static readonly layer = (
    options: SandboxWorldOptions,
  ): Layer.Layer<SandboxWorld, never, Home | FileSystem.FileSystem | Path.Path> =>
    Layer.effect(
      SandboxWorld,
      Effect.gen(function* () {
        const home = yield* Home
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const scope = yield* Effect.scope
        const seededFile = yield* Effect.orDie(home.file(SANDBOX_FILE, SANDBOX_FILE_SPEC))
        const seeds: ReadonlyArray<SeedInfo> =
          options.seeds ?? SEED_PROFILES.map((base) => ({ name: base, base }))
        const refused = (message: Text) => new Refused({ message })

        const bind = (conversation: string, action: string | undefined) =>
          Effect.gen(function* () {
            if (!options.hub.playNext(conversation, action)) {
              return yield* refused(SandboxMessages.text("unknownConversation", { conversation }))
            }
          })

        const control = SandboxControl.of({
          userHome: isolatedUserHome(home.directory),
          playConversation: Effect.fn("sandbox.SandboxControl.playConversation")(function* (
            conversation: string,
            asked?: { readonly action?: string },
          ) {
            yield* bind(conversation, asked?.action).pipe(
              Effect.catch(() =>
                Effect.die(new Error(`No scripted conversation is named ${conversation}.`)),
              ),
            )
          }),
        })
        const env = Context.make(SandboxControl, control).pipe(
          Context.add(FileSystem.FileSystem, fs),
          Context.add(Path.Path, path),
        )

        const cues = cuesOf(options.plugins)

        const happen = Effect.fn("sandbox.SandboxWorld.happen")(function* (
          name: string,
          args: unknown,
        ) {
          const found = cues.filter(({ info }) =>
            name.includes("/") ? info.id === name : info.name === name,
          )
          if (found.length > 1) {
            return yield* refused(
              SandboxMessages.text("ambiguousCue", {
                cue: name,
                ids: found.map(({ info }) => info.id).join(", "),
              }),
            )
          }
          const [one] = found
          const shortName = one?.info.name ?? name.slice(name.lastIndexOf("/") + 1)
          if (one === undefined) {
            // Not a plugin's: perhaps what a scripted session waits for.
            if ((yield* options.hub.happen(shortName)) > 0) return
            return yield* refused(SandboxMessages.text("unknownCue", { cue: name }))
          }
          const decoded =
            one.cue.args === undefined
              ? args
              : yield* Schema.decodeUnknownEffect(one.cue.args)(args ?? {}).pipe(
                  Effect.mapError((error) =>
                    refused(
                      SandboxMessages.text("badArgs", { cue: one.info.id, reason: error.message }),
                    ),
                  ),
                )
          yield* one.cue.run(decoded).pipe(
            Effect.provide(env),
            Effect.catchCause((cause) =>
              Effect.fail(
                refused(
                  SandboxMessages.text("cueFailed", {
                    cue: one.info.id,
                    reason: Cause.pretty(cause),
                  }),
                ),
              ),
            ),
          )
          // A scripted session may wait for it too.
          yield* options.hub.happen(shortName)
        })

        return SandboxWorld.of({
          info: Effect.map(seededFile.read, (seeded) => ({
            home: home.directory,
            pace: options.hub.pace ?? options.pace,
            profile: seeded.profile ?? options.profile,
            restartable: options.restart !== null,
            seed: seeded.seed,
            seeds,
          })),
          cues: cues.map(({ info }) => info),
          happen,
          setPace: Effect.fn("sandbox.SandboxWorld.setPace")(function* (pace: number) {
            yield* Effect.sync(() => {
              options.hub.pace = pace
            })
          }),
          restart: Effect.fn("sandbox.SandboxWorld.restart")(function* (seed: string) {
            const startAgain = options.restart
            if (startAgain === null) return yield* refused(SandboxMessages.text("notRestartable"))
            if (!seeds.some(({ name }) => name === seed)) {
              return yield* refused(SandboxMessages.text("unknownSeed", { seed }))
            }
            yield* Effect.sleep(RESTART_AFTER_MS).pipe(
              Effect.andThen(startAgain(seed)),
              Effect.forkIn(scope, { startImmediately: true }),
            )
          }),
          playConversation: Effect.fn("sandbox.SandboxWorld.playConversation")(function* (
            conversation: string,
            action?: string,
          ) {
            yield* bind(conversation, action)
          }),
          env,
        })
      }),
    )
}
