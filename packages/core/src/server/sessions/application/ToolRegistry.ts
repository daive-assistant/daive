import { createHash } from "node:crypto"
import { Refused, SessionsMessages, type Text } from "@daive/sdk/contracts"
import type { RedirectRule, SessionTool } from "@daive/sdk/server"
import { toolNameOf } from "@daive/sdk/server"
import { Context, Effect, Layer, Schema, type Scope, type Stream, SubscriptionRef } from "effect"

/** A tool given to the sessions, under the name a session's spec asks for it by. */
export interface RegisteredTool {
  /** `core` or the plugin that gave it. */
  readonly owner: string
  readonly name: string
  // biome-ignore lint/suspicious/noExplicitAny: a registry of tools of any parameters
  readonly tool: SessionTool<any>
  /**
   * Given only to the sessions I opened myself (`isMine`), never by its name: a tool of the core's
   * own (`core_find_actions`), registered with `"mine"`.
   */
  readonly mine?: true
}

/** A Claude Code plugin folder a Daive plugin ships, and that plugin. */
export interface ClaudePluginFolder {
  readonly plugin: string
  readonly directory: string
}

const TOOL_NAME = /^[a-z][a-z0-9_]{0,39}$/

/** The owner of the core's own registrations: its rules come before the plugins'. */
const CORE = "core"

/** Claude Code's tools refused together, with what Claude reads of each call. */
export interface Redirect {
  readonly tools: ReadonlyArray<string>
  readonly reason: string
}

/** What one rule of `owner` said of a process, `null` when it lets its tools through. */
export interface RedirectSaid {
  readonly owner: string
  readonly tools: ReadonlyArray<string>
  readonly reason: string | null
}

/**
 * The redirects of a process, from what each rule said in the order of registration: for each
 * tool, the reasons of the rules that name it, the core's first, joined by a space; then the
 * tools that read the same reason, together, in the order they were first named. A rule that
 * said `null` refuses nothing; a tool named by none of the others goes through.
 */
export const redirectsOf = (said: ReadonlyArray<RedirectSaid>): ReadonlyArray<Redirect> => {
  const ordered = [
    ...said.filter((one) => one.owner === CORE),
    ...said.filter((one) => one.owner !== CORE),
  ]
  const reasons = new Map<string, Array<string>>()
  for (const { tools, reason } of ordered) {
    if (reason === null || reason.trim() === "") continue
    for (const tool of new Set(tools)) {
      const of = reasons.get(tool) ?? []
      if (!of.includes(reason)) of.push(reason)
      reasons.set(tool, of)
    }
  }
  const byReason = new Map<string, Array<string>>()
  for (const [tool, of] of reasons) {
    const reason = of.join(" ")
    byReason.set(reason, [...(byReason.get(reason) ?? []), tool])
  }
  return [...byReason].map(([reason, tools]) => ({ tools, reason }))
}

/**
 * What a process of a session reads of `registered`: its name, what the model reads of it (its
 * description and the JSON Schema of its parameters) and whether every session gets it. Not its
 * handler: a process calls the tool by name, so the handler it runs is always the current one.
 */
const toolShapeOf = ({ name, tool, mine }: RegisteredTool) => {
  let schema: unknown
  try {
    const document = Schema.toJsonSchemaDocument(tool.parameters)
    schema = { schema: document.schema, definitions: document.definitions }
  } catch {
    // What a process could not open with either: it still tells one tool from another.
    schema = null
  }
  return [name, tool.description, schema, tool.everywhere === true, mine === true]
}

/**
 * A digest of what a process of a session is opened with: the shape of each tool, the rules and
 * the Claude Code plugin folders, each in a fixed order. Equal shapes give equal digests, whoever
 * registered them and however many times.
 */
export const shapeDigestOf = (
  tools: ReadonlyArray<RegisteredTool>,
  rules: ReadonlyArray<string>,
  folders: ReadonlyArray<ClaudePluginFolder>,
  redirects: ReadonlyArray<{ readonly owner: string; readonly tools: ReadonlyArray<string> }> = [],
): string => {
  const byText = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0)
  const shape = [
    tools.map(toolShapeOf).sort((left, right) => byText(String(left[0]), String(right[0]))),
    [...rules].sort(byText),
    folders
      .map((one) => [one.plugin, one.directory])
      .sort((left, right) => byText(`${left[0]}\0${left[1]}`, `${right[0]}\0${right[1]}`)),
    // What a redirect says is read as a process opens: its owner and its tools are its shape.
    ...(redirects.length === 0
      ? []
      : [
          redirects
            .map((one) => `${one.owner}\0${[...one.tools].sort(byText).join("\0")}`)
            .sort(byText),
        ]),
  ]
  return createHash("sha256").update(JSON.stringify(shape)).digest("hex").slice(0, 16)
}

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
     * `to: "mine"` gives it to the sessions I opened myself alone (`isMine`), never by its name:
     * the core's option, which `SessionTools.register` of a plugin never passes.
     */
    readonly register: (
      owner: string,
      // biome-ignore lint/suspicious/noExplicitAny: a registry of tools of any parameters
      tool: SessionTool<any>,
      to?: "mine",
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * As `register`, for a tool the person made with the plugin `owner` (`SessionTools.registerMade`):
     * a name that is not valid, taken, or one of `reserved` (those of the plugin's handle) is
     * refused with why, for them. One that `writes` without `confirm` still dies.
     */
    readonly registerMade: (
      owner: string,
      // biome-ignore lint/suspicious/noExplicitAny: a registry of tools of any parameters
      tool: SessionTool<any>,
      reserved: ReadonlyArray<string>,
    ) => Effect.Effect<void, Refused, Scope.Scope>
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
     * Refuses a call of Claude Code's own tools `rule.tools` with what `rule.say` says, in every
     * process of a session opened until the scope closes (`SessionRules.redirect`, a plugin's, or
     * the core's own with the owner `core`).
     */
    readonly registerRedirect: (
      owner: string,
      rule: RedirectRule,
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * The redirects of a process opened now for a session that has the tools of Daive `given`
     * (`core_sleep_until`): each rule asked again (`redirectsOf`); one that dies says nothing and
     * is logged by its owner.
     */
    readonly redirects: (given: ReadonlySet<string>) => Effect.Effect<ReadonlyArray<Redirect>>
    /**
     * The tools of a session that asked for `named`: those and the ones every session gets; or,
     * given `only`, those of `only` and no other. A tool registered `"mine"` is in neither: it is
     * given when `mine` is true (a session I opened myself, `isMine`) and `only` is not, whatever
     * `named` or `only` says.
     */
    readonly toolsFor: (
      named: ReadonlyArray<string>,
      only?: ReadonlyArray<string>,
      mine?: boolean,
    ) => Effect.Effect<ReadonlyArray<RegisteredTool>>
    /** A count of the tools' registrations: now, then each time a tool comes or goes. */
    readonly toolChanges: Stream.Stream<number>
    readonly claudePlugins: Effect.Effect<ReadonlyArray<string>>
    /**
     * What a process of a session is opened with, as a digest of the shape of the tools (name,
     * description, parameters, `everywhere`), of the plugins' rules and of the Claude Code plugin
     * folders: equal shapes, equal revision, so a tool that comes back with another handler
     * leaves it as it was. A process opened at another revision is stale.
     */
    readonly revision: Effect.Effect<string>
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
      /** How many times a tool or a plugin's rules came or went: what the catalog follows. */
      const registrations = yield* SubscriptionRef.make(0)
      const changed = SubscriptionRef.update(registrations, (count) => count + 1)
      /** The plugins' rules, each registration apart. */
      const ruleSets = new Map<
        symbol,
        { readonly owner: string; readonly rules: Effect.Effect<ReadonlyArray<string>> }
      >()
      const rules = Effect.suspend(() =>
        Effect.forEach([...ruleSets.values()], (set) =>
          set.rules.pipe(
            Effect.catchDefect(() =>
              Effect.as(
                Effect.logWarning("A plugin's session rules could not be read").pipe(
                  Effect.annotateLogs({ plugin: set.owner }),
                ),
                [] as ReadonlyArray<string>,
              ),
            ),
          ),
        ),
      ).pipe(Effect.map((all) => [...new Set(all.flat())]))
      /** The redirects, each registration apart, in their order. */
      const redirectRules = new Map<
        symbol,
        { readonly owner: string; readonly rule: RedirectRule }
      >()
      /**
       * Puts `tool` of `owner` in place until the scope closes, its name checked in the same step:
       * two at once never both take it. `bad` says the failure of a name that is not one, or taken.
       */
      const put = <E>(
        owner: string,
        // biome-ignore lint/suspicious/noExplicitAny: a registry of tools of any parameters
        tool: SessionTool<any>,
        bad: (why: "invalid" | "taken") => Effect.Effect<never, E>,
        options: { readonly mine?: boolean; readonly reserved?: ReadonlyArray<string> } = {},
      ): Effect.Effect<void, E, Scope.Scope> => {
        const name = toolNameOf(owner, tool.name)
        // A write asks the person at every call, on its own preview: none may skip the card.
        if (tool.writes === true && tool.confirm === undefined) {
          return Effect.die(
            new Error(
              `The tool "${tool.name}" of ${owner} writes outside without a confirmation: give it "confirm", with the preview of what each call writes.`,
            ),
          )
        }
        const taken = () => options.reserved?.includes(tool.name) === true || tools.has(name)
        return Effect.acquireRelease(
          Effect.suspend(() => {
            if (!TOOL_NAME.test(tool.name)) return bad("invalid")
            if (taken()) return bad("taken")
            tools.set(name, { owner, name, tool, ...(options.mine ? { mine: true } : {}) })
            return changed
          }),
          () =>
            Effect.andThen(
              Effect.sync(() => tools.delete(name)),
              changed,
            ),
        )
      }
      return ToolRegistry.of({
        register: Effect.fn("sessions.ToolRegistry.register")(function* (owner, tool, to) {
          yield* put(
            owner,
            tool,
            (why) =>
              Effect.die(
                new Error(
                  why === "invalid"
                    ? `The tool "${tool.name}" of ${owner} has no valid name: lower case, digits and underscores.`
                    : `${owner} registers its tool "${tool.name}" twice.`,
                ),
              ),
            { mine: to === "mine" },
          )
        }),
        registerMade: Effect.fn("sessions.ToolRegistry.registerMade")(
          function* (owner, tool, reserved) {
            const refused = (message: Text) => Effect.fail(new Refused({ message }))
            yield* put(
              owner,
              tool,
              (why) =>
                refused(
                  SessionsMessages.text(why === "invalid" ? "toolNameInvalid" : "toolNameTaken", {
                    name: tool.name,
                  }),
                ),
              { reserved },
            )
          },
        ),
        registerClaudePlugin: Effect.fn("sessions.ToolRegistry.registerClaudePlugin")(
          function* (owner, directory) {
            const given = { plugin: owner, directory }
            yield* Effect.acquireRelease(
              SubscriptionRef.update(claudePlugins, (all) => [
                ...all.filter((one) => one.directory !== directory),
                given,
              ]),
              // Its own registration alone: a version that closes late leaves the next one's.
              () =>
                SubscriptionRef.update(claudePlugins, (all) => all.filter((one) => one !== given)),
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
        rules: rules.pipe(Effect.withSpan("sessions.ToolRegistry.rules")),
        registerRedirect: Effect.fn("sessions.ToolRegistry.registerRedirect")(
          function* (owner, rule) {
            const key = Symbol(owner)
            const kept = { owner, rule: { tools: [...rule.tools], say: rule.say } }
            yield* Effect.acquireRelease(
              Effect.andThen(
                Effect.sync(() => redirectRules.set(key, kept)),
                changed,
              ),
              () =>
                Effect.andThen(
                  Effect.sync(() => redirectRules.delete(key)),
                  changed,
                ),
            )
          },
        ),
        redirects: Effect.fn("sessions.ToolRegistry.redirects")(function* (given) {
          const said = yield* Effect.forEach([...redirectRules.values()], ({ owner, rule }) =>
            Effect.sync(() => rule.say(given)).pipe(
              Effect.catchDefect(() =>
                Effect.as(
                  Effect.logWarning("A plugin's redirect could not be read").pipe(
                    Effect.annotateLogs({ plugin: owner }),
                  ),
                  null,
                ),
              ),
              Effect.map((reason): RedirectSaid => ({ owner, tools: rule.tools, reason })),
            ),
          )
          return redirectsOf(said)
        }),
        toolsFor: Effect.fn("sessions.ToolRegistry.toolsFor")(function* (named, only, mine) {
          return [...tools.values()].filter((registered) =>
            registered.mine === true
              ? mine === true && only === undefined
              : only === undefined
                ? registered.tool.everywhere === true || named.includes(registered.name)
                : only.includes(registered.name),
          )
        }),
        toolChanges: SubscriptionRef.changes(registrations),
        claudePlugins: Effect.map(SubscriptionRef.get(claudePlugins), (all) =>
          all.map((one) => one.directory),
        ),
        claudePluginChanges: SubscriptionRef.changes(claudePlugins),
        names: Effect.sync(() => [...tools.keys()]),
        registered: Effect.sync(() => [...tools.values()]),
        revision: Effect.gen(function* () {
          const folders = yield* SubscriptionRef.get(claudePlugins)
          const redirects = [...redirectRules.values()].map(({ owner, rule }) => ({
            owner,
            tools: rule.tools,
          }))
          return shapeDigestOf([...tools.values()], yield* rules, folders, redirects)
        }),
      })
    }),
  )
}
