import {
  type ActionDef,
  Binding,
  ButtonFile,
  buttonLookOf,
  Effects,
  InputSpec,
  Issue,
  literal,
  OutputSpec,
  PlacementRule,
  type SecretUse,
  secretWriteOf,
  Value,
  WorkspaceHint,
} from "@daive/sdk/contracts"
import { Schema } from "effect"

/** The action kind Scripts registers: a script is launched as `{ kind: "script", name }`. */
export const SCRIPT_KIND = "script"

/** A script's description, in its folder. */
export const SCRIPT_FILE = "script.json"

/** A script's program, in its folder: the file its default export is read from. */
export const SCRIPT_PROGRAM = "script.ts"

/** The TypeScript project of a script's folder, one committed line that extends its `.types` file. */
export const TSCONFIG_FILE = "tsconfig.json"

/**
 * The folder beside the scripts where Daive writes what the editors complete a script with. It
 * holds paths of this machine, so it ignores itself in git; it is never a script (`ScriptName`).
 */
export const TYPES_FOLDER = ".types"

/** The prefix of a module a script imports from Daive: `import { log } from "daive:core"`. */
export const SCRIPT_MODULE_PREFIX = "daive:"

/** The module every script gets: the functions of `daive:core`. */
export const CORE_SCRIPT_MODULE = "core"

/** The module of the catalog's actions, typed: `daive:actions`. */
export const ACTIONS_SCRIPT_MODULE = "actions"

/** The ids a plugin's module may not take: Daive's own modules. */
/** The module of the project's variables, each by its name: `daive:variables`. */
export const VARIABLES_SCRIPT_MODULE = "variables"

export const RESERVED_SCRIPT_MODULES: ReadonlyArray<string> = [
  CORE_SCRIPT_MODULE,
  ACTIONS_SCRIPT_MODULE,
  VARIABLES_SCRIPT_MODULE,
]

/** The specifier a script imports the module `id` by (`daive:gitlab`). */
export const scriptModuleOf = (id: string): string => `${SCRIPT_MODULE_PREFIX}${id}`

/** Lower case, digits and `-`, starting with a letter or a digit: the pattern of a script's name. */
export const SCRIPT_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/

/** A script's name: its folder's name, and its action's. */
export const ScriptName = Schema.String.check(Schema.isPattern(SCRIPT_NAME_PATTERN))
export type ScriptName = typeof ScriptName.Type

/** Whether `name` can be a script's: what a folder must be called to be read as one. */
export const isScriptName = (name: string): boolean => SCRIPT_NAME_PATTERN.test(name)

/**
 * The bounds of a script's run. The time a call waits on Daive (a confirmation, a child run, an
 * `ask`) is not counted in its timeout.
 */
export const SCRIPT_LIMITS = {
  defaultTimeoutSeconds: 120,
  maxTimeoutSeconds: 3_600,
  /** After SIGTERM to its process group, SIGKILL. */
  killGraceMs: 2_000,
  /** After its main process exits, what its pipes still get before the group is killed. */
  drainGraceMs: 1_000,
  logBytes: 1_048_576,
  /** What its default export returns, as JSON. */
  resultBytes: 1_048_576,
  /** The body of one call it makes to Daive. */
  callBytes: 1_048_576,
  /** The rows of the plugins' stores one call gives it, as JSON. */
  rowsBytes: 8_388_608,
  /** Its state, as JSON. */
  stateBytes: 65_536,
  /** Scripts launching scripts: the deepest chain. */
  maxDepth: 5,
  /**
   * The time its calls wait on Daive is left out of its timeout, up to this much in all: past
   * `timeout` plus this, by the wall clock, its process group is stopped as on timeout. A day: a
   * confirmation I answer the next morning still finds the run.
   */
  heldSecondsAtMost: 86_400,
  /** The calls to Daive it may have held at once; a call past them is refused. */
  callsAtOnce: 8,
  /** Among them, its questions to Claude. */
  asksAtOnce: 2,
} as const

/** The bounds of one `ask` of `daive:core`. */
export const ASK_LIMITS = {
  defaultTimeoutSeconds: 120,
  minTimeoutSeconds: 5,
  maxTimeoutSeconds: 900,
  /** Turns of its session. */
  maxTurns: 3,
  /** How many times Claude is told what is wrong with its answer before the ask fails. */
  corrections: 2,
} as const

/** The version of `script.json` this plugin reads and writes. */
export const SCRIPT_FILE_VERSION = 1

/**
 * `script.json`, as a person or Claude writes it, in git. Unknown keys are kept on save. A script
 * is TypeScript only (`script.ts`): it receives its inputs as its first argument, never in its
 * environment, and no secret nor setting of a plugin reaches it.
 */
export const ScriptFile = Schema.Struct({
  version: Schema.Literal(SCRIPT_FILE_VERSION),
  /** A short title ("Ready for review"); the name without it. */
  title: Schema.optionalKey(Schema.String),
  /** One sentence. */
  description: Schema.String,
  /** Its next-step button: a shorter label, an icon, a color. */
  button: Schema.optionalKey(ButtonFile),
  inputs: Schema.Array(InputSpec),
  /**
   * Example data, by input: what "Test" starts with. An input it does not name, or whose value no
   * longer fits, gets one made up from its type. No launch reads it.
   */
  example: Schema.optionalKey(Schema.Record(Schema.String, Value)),
  /** What its default export returns is read as these. */
  outputs: Schema.Array(OutputSpec),
  /** The kinds of target it plugs onto; none: launched on a workspace, or on nothing (`placement`). */
  bindings: Schema.Array(Binding),
  /** The only workspaces it works in, as each machine finds them; every one without it. */
  workspaces: Schema.optionalKey(Schema.Array(WorkspaceHint)),
  /** `false`: its targets do not offer it in their menus; it is launched from anywhere else. */
  inMenus: Schema.optionalKey(Schema.Boolean),
  /**
   * `Here` without one. `NoWorkspace`: it needs no workspace, so none is asked for, and it runs in
   * an empty folder of its run's own.
   */
  placement: Schema.optionalKey(PlacementRule),
  effects: Effects,
  /**
   * The functions that write it may call without asking me, once I approved its folder as it is:
   * `["gitlab.add_labels"]`. None without it: every write asks. What I approved counts, never what
   * the file says while the script runs. A request that uses a secret is named by its method and
   * its address, `"POST https://api.acme.com/deploys"`: the vault approves that one, on its page.
   */
  writes: Schema.optionalKey(Schema.Array(Schema.String)),
  /**
   * The secrets of mine its requests may name (`secrets.fetch`), as my vault calls them:
   * `["ACME_TOKEN"]`. Never a value: whoever runs the script has their own in their vault.
   */
  secrets: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Seconds, 1 to 3,600; `SCRIPT_LIMITS.defaultTimeoutSeconds` without one. */
  timeout: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: SCRIPT_LIMITS.maxTimeoutSeconds })),
  ),
  /**
   * It runs code nobody reviewed: a `HOME` of its own in a temporary folder, no SSH agent. Not a
   * sandbox: it still has my rights on my files and my network.
   */
  isolated: Schema.optionalKey(Schema.Boolean),
})
export type ScriptFile = typeof ScriptFile.Type

/** The writes `file` declares, once each: the functions it would call without asking me. */
export const writesOf = (file: Pick<ScriptFile, "writes">): ReadonlyArray<string> => [
  ...new Set(file.writes ?? []),
]

/**
 * `file` declaring the write `id` (`on`), after those it declares already, or no longer: the key
 * goes once it declares none, as a new script's file has none.
 */
export const withWrite = (file: ScriptFile, id: string, on: boolean): ScriptFile => {
  const current = writesOf(file)
  const next = on
    ? current.includes(id)
      ? current
      : [...current, id]
    : current.filter((one) => one !== id)
  const { writes: _, ...rest } = file
  return next.length === 0 ? rest : { ...rest, writes: next }
}

/** The secrets `file` declares, once each. */
export const secretsOf = (file: Pick<ScriptFile, "secrets">): ReadonlyArray<string> => [
  ...new Set(file.secrets ?? []),
]

/** Those of its writes that are requests with a secret, `<METHOD> <address>`. */
export const secretWritesOf = (file: Pick<ScriptFile, "writes">): ReadonlyArray<string> =>
  writesOf(file).filter((write) => secretWriteOf(write) !== null)

/** Who the vault knows the script `name` as. */
export const vaultUserOf = (name: string): string => `${SCRIPT_KIND}:${name}`

/** What the script asks of my vault, as its folder is at `digest`; `null`: it names no secret. */
export const secretUseOf = (
  name: string,
  file: Pick<ScriptFile, "secrets" | "writes">,
  digest: string,
): SecretUse | null =>
  secretsOf(file).length === 0
    ? null
    : { user: vaultUserOf(name), digest, secrets: secretsOf(file), writes: secretWritesOf(file) }

/** The timeout of a run of `file`, in seconds. */
export const timeoutOf = (file: Pick<ScriptFile, "timeout">): number =>
  file.timeout ?? SCRIPT_LIMITS.defaultTimeoutSeconds

/**
 * The file of a new script: nothing declared, it changes files here, launched on a workspace. What
 * a folder whose `script.json` cannot be read shows too, with its issue, so that nothing runs.
 */
export const emptyScriptFile = (): ScriptFile => ({
  version: SCRIPT_FILE_VERSION,
  description: "",
  inputs: [],
  outputs: [],
  bindings: [],
  effects: "local",
})

/** A script as the plugin reads its folder. */
export const ScriptInfo = Schema.Struct({
  name: ScriptName,
  /** `emptyScriptFile` when `script.json` cannot be read (an issue says why). */
  file: ScriptFile,
  /** The fingerprint of every file of its folder: what a save's `base` and an approval record. */
  digest: Schema.String,
  /**
   * `scriptFileIssues`, the folder's own (a missing program, an unreadable file), and, where the
   * server knows the functions of now, those of its declared writes (`writesIssues`).
   */
  issues: Schema.Array(Issue),
  /** The variables of the project its files import, by name; absent: none. */
  variables: Schema.optionalKey(Schema.Array(Schema.String)),
  /**
   * What its files import from the plugins' modules, each as `<plugin>.<name>` with the name its
   * module exports (`gitlab.addLabels`); absent: nothing.
   */
  uses: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type ScriptInfo = typeof ScriptInfo.Type

/**
 * The definition the catalog lists for a script, of the kind `script`: its title (its name
 * without one) and its description as written (`literal`), its next-step button, inputs, outputs,
 * bindings, placement, effects, its issues and its digest.
 */
export const actionDefOfScript = (script: ScriptInfo): ActionDef => {
  const button = buttonLookOf(script.file.button)
  const title = script.file.title?.trim() ?? ""
  return {
    name: script.name,
    label: literal(title === "" ? script.name : title),
    description: literal(script.file.description),
    ...(button === undefined ? {} : { button }),
    inputs: script.file.inputs,
    outputs: script.file.outputs,
    bindings: script.file.bindings,
    ...(script.file.placement === undefined ? {} : { placement: script.file.placement }),
    ...(script.file.workspaces === undefined ? {} : { workspaces: script.file.workspaces }),
    ...(script.file.inMenus === undefined ? {} : { inMenus: script.file.inMenus }),
    effects: script.file.effects,
    issues: script.issues,
    digest: script.digest,
    ...(script.variables === undefined ? {} : { variables: script.variables }),
  }
}
