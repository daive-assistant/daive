import type { Schema } from "effect"

/**
 * The tools a plugin gives Claude Code's sessions, declared once in its handle (`definePlugin(id,
 * { tools })`): what the model reads of each (its description, its parameters), by name. What a
 * call does is code, on the server (`SessionTools.register(Plugin.tools.greet, { handler })`);
 * a scripted conversation calls one by the same reference (`step.callDaive(Plugin.tools.greet,
 * { name: "Ada" })`), so that a name or an argument mistyped is TypeScript's error.
 */

/** A tool as a plugin declares it (`tool({ … })`), with the type of its input (`P`). */
export interface ToolDecl<P> {
  readonly _tag: "Tool"
  /** What the model reads to decide when to call it, in English. */
  readonly description: string
  // biome-ignore lint/suspicious/noExplicitAny: the parameters of any tool
  readonly parameters: Schema.Struct<any>
  /** The type of its input, never there at run time. */
  readonly "~input"?: P
}

/**
 * A tool of a plugin's sessions: what the model reads to decide when to call it (`description`,
 * in English), and its `parameters`, whose JSON Schema the model sees. Its name is its key in
 * `tools`: lower case, digits and underscores.
 */
export const tool = <const P extends Schema.Struct.Fields>(declaration: {
  readonly description: string
  readonly parameters: Schema.Struct<P>
}): ToolDecl<Schema.Struct.Type<P>> => ({
  _tag: "Tool",
  description: declaration.description,
  parameters: declaration.parameters,
})

/** The tools of a plugin, by name. */
// biome-ignore lint/suspicious/noExplicitAny: tools of any input
export type ToolsDeclaration = Readonly<Record<string, ToolDecl<any>>>

/**
 * A tool by its full name, its input typed `P`: what a scripted conversation calls
 * (`step.callDaive`) and a session's spec names (`fullName`).
 */
export interface ToolRef<P> {
  readonly _tag: "ToolRef"
  /** Its full name (`hello_greet`), as the model sees it after `mcp__daive__`. */
  readonly fullName: string
  /** The type of its input, never there at run time. */
  readonly "~input"?: P
}

/**
 * A tool of a plugin's handle (`Plugin.tools.greet`): what `SessionTools.register` takes, with
 * what the model reads of it.
 */
export interface DeclaredToolRef<P> extends ToolRef<P> {
  /** Its owner: the plugin's id. */
  readonly plugin: string
  /** Its name in the plugin (`greet`). */
  readonly name: string
  readonly description: string
  // biome-ignore lint/suspicious/noExplicitAny: the parameters of any tool
  readonly parameters: Schema.Struct<any>
}

type InputOf<T> = T extends ToolDecl<infer P> ? P : never

/** The references of the tools `T`, by name. */
export type ToolRefs<T> = T extends ToolsDeclaration
  ? { readonly [K in keyof T]: DeclaredToolRef<InputOf<T[K]>> }
  : // biome-ignore lint/complexity/noBannedTypes: a plugin that gives no tool has none
    {}

/** The full name of the tool `name` of the plugin `plugin`, as `SessionSpec.tools` takes it. */
export const toolNameOf = (plugin: string, name: string) => `${plugin.replaceAll("-", "_")}_${name}`

/** The references of the tools `declaration` of the plugin `plugin`. */
export const toolRefsOf = <T extends ToolsDeclaration>(
  plugin: string,
  declaration: T,
): ToolRefs<T> =>
  Object.fromEntries(
    Object.entries(declaration).map(([name, decl]) => [
      name,
      {
        _tag: "ToolRef",
        fullName: toolNameOf(plugin, name),
        plugin,
        name,
        description: decl.description,
        parameters: decl.parameters,
      } satisfies DeclaredToolRef<unknown>,
    ]),
  ) as ToolRefs<T>

/**
 * A tool by its names, when no handle is at hand: another plugin's (an agent's conversation that
 * calls GitLab's), the one the core makes of an operation (`toolOf("gitlab", "post_review")`), or
 * the core's own tests. Its input is not typed.
 */
export const toolOf = (plugin: string, name: string): ToolRef<unknown> => ({
  _tag: "ToolRef",
  fullName: toolNameOf(plugin, name),
})
