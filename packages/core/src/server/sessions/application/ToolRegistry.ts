import type { SessionTool } from "@daive/sdk/server"
import { toolNameOf } from "@daive/sdk/server"
import { Context, Effect, Layer, type Scope, type Stream, SubscriptionRef } from "effect"

/** A tool given to the sessions, under the name a session's spec asks for it by. */
export interface RegisteredTool {
  /** `core` or the plugin that gave it. */
  readonly owner: string
  readonly name: string
  // biome-ignore lint/suspicious/noExplicitAny: a registry of tools of any parameters
  readonly tool: SessionTool<any>
}

/** A Claude Code plugin folder a Daive plugin ships, and that plugin. */
export interface ClaudePluginFolder {
  readonly plugin: string
  readonly directory: string
}

const TOOL_NAME = /^[a-z][a-z0-9_]{0,39}$/

/**
 * What is given to the sessions of Claude Code: the plugins' tools, the plugins' rules and their
 * Claude Code plugin folders, each until its scope closes. The givers write it and the
 * sessions read it, so that neither knows the other: a registry open to anyone, keyed by name.
 */
export class ToolRegistry extends Context.Service<
  ToolRegistry,
  {
    /**
     * Gives the sessions the tool `tool` of `owner`, until the scope closes. Dies on a name that is
     * not valid or taken, and on a tool that `writes` without `confirm`: its plugin does not load.
     */
    readonly register: (
      owner: string,
      // biome-ignore lint/suspicious/noExplicitAny: a registry of tools of any parameters
      tool: SessionTool<any>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * Gives the sessions the Claude Code plugin folder `directory`, shipped by the Daive plugin
     * `owner`, until the scope closes.
     */
    readonly registerClaudePlugin: (
      owner: string,
      directory: string,
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * Adds what `rules` gives, permission rules of Claude Code, to the `disallowedTools` of every
     * process of a session, until the scope closes (`SessionRules`, a plugin's).
     */
    readonly registerRules: (
      owner: string,
      rules: Effect.Effect<ReadonlyArray<string>>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * The rules every process opened now gets: each registration run again, so that what it reads
     * reaches the next process; one that dies adds nothing and is logged by its owner.
     */
    readonly rules: Effect.Effect<ReadonlyArray<string>>
    /**
     * The tools of a session that asked for `named`: those and the ones every session gets; or,
     * given `only`, those of `only` and no other.
     */
    readonly toolsFor: (
      named: ReadonlyArray<string>,
      only?: ReadonlyArray<string>,
    ) => Effect.Effect<ReadonlyArray<RegisteredTool>>
    /** A count of the tools' registrations: now, then each time a tool comes or goes. */
    readonly toolChanges: Stream.Stream<number>
    readonly claudePlugins: Effect.Effect<ReadonlyArray<string>>
    /**
     * What a process of a session is opened with, as a number that changes each time a tool, a
     * plugin's rules or a Claude Code plugin folder comes or goes: a process opened at another
     * revision is stale.
     */
    readonly revision: Effect.Effect<number>
    /** The Claude Code plugin folders and who ships each, at once and then on every change. */
    readonly claudePluginChanges: Stream.Stream<ReadonlyArray<ClaudePluginFolder>>
    /** The names of every tool given now, as a session's spec names them. */
    readonly names: Effect.Effect<ReadonlyArray<string>>
    /** Every tool given now, with its owner. */
    readonly registered: Effect.Effect<ReadonlyArray<RegisteredTool>>
  }
>()("@daive/core/server/sessions/ToolRegistry") {
  static readonly layer = Layer.effect(
    ToolRegistry,
    Effect.gen(function* () {
      const tools = new Map<string, RegisteredTool>()
      const claudePlugins = yield* SubscriptionRef.make<ReadonlyArray<ClaudePluginFolder>>([])
      const revision = yield* SubscriptionRef.make(0)
      const changed = SubscriptionRef.update(revision, (count) => count + 1)
      /** How many times the Claude Code plugin folders changed. */
      let folders = 0
      /** The plugins' rules, each registration apart. */
      const ruleSets = new Map<
        symbol,
        { readonly owner: string; readonly rules: Effect.Effect<ReadonlyArray<string>> }
      >()
      return ToolRegistry.of({
        register: Effect.fn("sessions.ToolRegistry.register")(function* (owner, tool) {
          const name = toolNameOf(owner, tool.name)
          if (!TOOL_NAME.test(tool.name)) {
            return yield* Effect.die(
              new Error(
                `The tool "${tool.name}" of ${owner} has no valid name: lower case, digits and underscores.`,
              ),
            )
          }
          if (tools.has(name)) {
            return yield* Effect.die(new Error(`${owner} registers its tool "${tool.name}" twice.`))
          }
          // A write asks the person at every call, on its own preview: none may skip the card.
          if (tool.writes === true && tool.confirm === undefined) {
            return yield* Effect.die(
              new Error(
                `The tool "${tool.name}" of ${owner} writes outside without a confirmation: give it "confirm", with the preview of what each call writes.`,
              ),
            )
          }
          yield* Effect.acquireRelease(
            Effect.andThen(
              Effect.sync(() => tools.set(name, { owner, name, tool })),
              changed,
            ),
            () =>
              Effect.andThen(
                Effect.sync(() => tools.delete(name)),
                changed,
              ),
          )
        }),
        registerClaudePlugin: Effect.fn("sessions.ToolRegistry.registerClaudePlugin")(
          function* (owner, directory) {
            yield* Effect.acquireRelease(
              Effect.andThen(
                Effect.sync(() => folders++),
                SubscriptionRef.update(claudePlugins, (all) => [
                  ...all.filter((one) => one.directory !== directory),
                  { plugin: owner, directory },
                ]),
              ),
              () =>
                Effect.andThen(
                  Effect.sync(() => folders++),
                  SubscriptionRef.update(claudePlugins, (all) =>
                    all.filter((one) => one.directory !== directory),
                  ),
                ),
            )
          },
        ),
        registerRules: Effect.fn("sessions.ToolRegistry.registerRules")(function* (owner, rules) {
          const key = Symbol(owner)
          yield* Effect.acquireRelease(
            Effect.andThen(
              Effect.sync(() => ruleSets.set(key, { owner, rules })),
              changed,
            ),
            () =>
              Effect.andThen(
                Effect.sync(() => ruleSets.delete(key)),
                changed,
              ),
          )
        }),
        rules: Effect.suspend(() =>
          Effect.forEach([...ruleSets.values()], ({ owner, rules }) =>
            rules.pipe(
              Effect.catchDefect(() =>
                Effect.as(
                  Effect.logWarning("A plugin's session rules could not be read").pipe(
                    Effect.annotateLogs({ plugin: owner }),
                  ),
                  [] as ReadonlyArray<string>,
                ),
              ),
            ),
          ),
        ).pipe(
          Effect.map((all) => [...new Set(all.flat())]),
          Effect.withSpan("sessions.ToolRegistry.rules"),
        ),
        toolsFor: Effect.fn("sessions.ToolRegistry.toolsFor")(function* (named, only) {
          return [...tools.values()].filter(({ name, tool }) =>
            only === undefined
              ? tool.everywhere === true || named.includes(name)
              : only.includes(name),
          )
        }),
        toolChanges: SubscriptionRef.changes(revision),
        claudePlugins: Effect.map(SubscriptionRef.get(claudePlugins), (all) =>
          all.map((one) => one.directory),
        ),
        claudePluginChanges: SubscriptionRef.changes(claudePlugins),
        names: Effect.sync(() => [...tools.keys()]),
        registered: Effect.sync(() => [...tools.values()]),
        // Both counts only grow: their sum changes whenever either does.
        revision: Effect.map(SubscriptionRef.get(revision), (count) => count + folders),
      })
    }),
  )
}
