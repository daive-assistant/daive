import { Context, type Effect, type Scope } from "effect"
import type { Issue, Refused } from "../contracts/index.ts"

/** The problems of a file as the model that wrote it reads them: where, which, and their values. */
export const problemsForModel = (issues: ReadonlyArray<Issue>) =>
  issues.map((issue) => ({ at: issue.at ?? null, code: issue.code, ...issue.params }))

/** A thing I wrote with a plugin (an agent, a page), as Dave lists it. */
export interface CraftItem {
  /** Its key among those of its craft: what `check` and `remove` take. */
  readonly name: string
  /** What I call it. */
  readonly label: string
  readonly description?: string
  /** What is wrong with it now, as the model reads it to fix it (`problemsForModel`): it does not work with one. */
  readonly problems: ReadonlyArray<unknown>
  /** What I still have to do myself before it works on this machine, in English. */
  readonly waits?: string
  /** Its page in Daive, a route of the app. */
  readonly route: string
}

interface CraftBase {
  /** What one is, lower case and dashes, unique in the plugin: `agent`, `view`. */
  readonly name: string
  /** What it is and when it is the right thing to make, in a sentence. English: a model reads it. */
  readonly description: string
  /** Its whole format and rules, in English, read just before one is written. */
  readonly reference: Effect.Effect<string>
  /** The full names of the plugin's own session tools that help write one (all of them read). */
  readonly tools?: ReadonlyArray<string>
  /** Those there are now, read again, those that do not read included. */
  readonly list: Effect.Effect<ReadonlyArray<CraftItem>>
  /** What more a closer look at `name` finds (its types, its compilation), when there is one. */
  readonly check?: (name: string) => Effect.Effect<unknown, Refused>
  /** Deletes `name`, its files with it. Dave calls it after my yes to a card, never before. */
  readonly remove: (name: string) => Effect.Effect<void, Refused>
}

/** One kept in files Dave writes itself, with Claude Code's editing tools. */
export interface FileCraft extends CraftBase {
  /** The folder of the files, absolute; it may not exist yet. Dave reads and writes in it. */
  readonly folder: string
  /** Where one is in `folder`: `<name>.json`, `<name>/script.ts`. */
  readonly files: string
}

/** One the plugin keeps in a file of its own data, which it alone writes. */
export interface KeptCraft extends CraftBase {
  /** Makes one (`name` null) or changes `name` whole, and gives its name. Refused, with why. */
  readonly save: (name: string | null, document: unknown) => Effect.Effect<string, Refused>
}

/**
 * A kind of thing I write with a plugin (an agent, a workflow, a view): what Dave, the core's own
 * conversation that changes my Daive, needs to write one as I would. In files, they come as a
 * `git pull` would bring them: whatever asks for my yes on such a file (a script to approve, a
 * schedule to turn on) still does, and the plugin says so in `reference` and `waits`.
 */
export type Craft = FileCraft | KeptCraft

/**
 * What I write with this plugin, given to Dave (`Craft`), each until the scope closes. A name that
 * is not one, or registered twice, dies with a message.
 */
export class Crafts extends Context.Service<
  Crafts,
  {
    readonly register: (craft: Craft) => Effect.Effect<void, never, Scope.Scope>
  }
>()("@daive/sdk/server/Crafts") {}
