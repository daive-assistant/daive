import { CORE_RELATIONS, isBuiltinField } from "@daive/sdk/contracts"

/**
 * The name rules of the catalog's registrations. A plugin registers its target kinds, its
 * operations and the kinds they work on by their local names (`merge_request`, `post_review`); the
 * core names them `<plugin>.<name>` wherever they leave the plugin, as it does for the kinds of its
 * store. An action kind is one global name, held by one owner. Each check gives the reason a
 * registration is refused, in English, or `null`: a refused registration is a defect of its plugin,
 * which fails the plugin's load with that reason.
 */

/** The owner of the core's own kinds, whose whole names are their local names. */
export const CORE_OWNER = "core"

/** A local name: a kind, an operation, an action kind (`merge_request`, `read_merge_request`). */
export const LOCAL_NAME = /^[a-z][a-z0-9_]{0,39}$/

/** The whole name of `owner`'s local name `name`: `<owner>.<name>`, or `name` for the core. */
export const wholeName = (owner: string, name: string): string =>
  owner === CORE_OWNER ? name : `${owner}.${name}`

/** Why `name` is not a local name `owner` may register as a `what`. */
export const localNameProblem = (owner: string, name: string, what: string): string | null => {
  if (name.includes(".")) {
    return `The ${what} "${name}" of ${owner} must be named by its local name, with no dot: the core names it "${wholeName(owner, "<name>")}" itself.`
  }
  return LOCAL_NAME.test(name)
    ? null
    : `The ${what} "${name}" of ${owner} has no valid name: lower case, digits and underscores, 40 at most, starting with a letter.`
}

/** What the checks read of a target kind (`TargetKind` of the SDK). */
export interface TargetKindDecl {
  readonly kind: string
  readonly fields: Readonly<Record<string, unknown>>
  readonly stages?: ReadonlyArray<{ readonly id: string }>
  readonly views?: ReadonlyArray<{ readonly id: string; readonly stages: ReadonlyArray<string> }>
  readonly store?: { readonly query: { readonly kind: string } }
}

const firstDuplicate = (names: ReadonlyArray<string>): string | undefined =>
  names.find((name, index) => names.indexOf(name) !== index)

/** Why `owner` may not register the target kind `decl`, given the whole names already registered. */
export const targetKindProblem = (
  owner: string,
  decl: TargetKindDecl,
  registered: ReadonlySet<string>,
): string | null => {
  const named = localNameProblem(owner, decl.kind, "target kind")
  if (named !== null) return named
  const whole = wholeName(owner, decl.kind)
  if (registered.has(whole)) return `The target kind "${whole}" is registered twice.`
  // A target of the store is the row itself: an event about the row and a launch on the target
  // name one thing only when the target kind is the kind of the rows.
  if (decl.store !== undefined && decl.store.query.kind !== decl.kind) {
    return `The target kind "${whole}" reads the rows of "${decl.store.query.kind}": a kind of the store is named as the kind of its rows.`
  }
  const builtin = Object.keys(decl.fields).find(isBuiltinField)
  if (builtin !== undefined) {
    return `The target kind "${whole}" declares the field "${builtin}", which every kind has already.`
  }
  const stages = (decl.stages ?? []).map((stage) => stage.id)
  const twiceStage = firstDuplicate(stages)
  if (twiceStage !== undefined) {
    return `The target kind "${whole}" declares the stage "${twiceStage}" twice.`
  }
  const views = decl.views ?? []
  const twiceView = firstDuplicate(views.map((view) => view.id))
  if (twiceView !== undefined) {
    return `The target kind "${whole}" declares the view "${twiceView}" twice.`
  }
  for (const view of views) {
    const unknown = view.stages.find((stage) => !stages.includes(stage))
    if (unknown !== undefined) {
      return `The view "${view.id}" of "${whole}" shows the stage "${unknown}", which its kind does not declare.`
    }
  }
  return null
}

/**
 * Why `owner` may not register the action kind `kind`, given who holds each kind registered now:
 * the name is global, so one held by another owner is refused as one registered twice is.
 */
export const actionKindProblem = (
  owner: string,
  kind: string,
  holders: ReadonlyMap<string, string>,
): string | null => {
  const named = localNameProblem(owner, kind, "action kind")
  if (named !== null) return named
  const holder = holders.get(kind)
  if (holder === undefined) return null
  return holder === owner
    ? `The action kind "${kind}" is registered twice.`
    : `The action kind "${kind}" of ${owner} is held by ${holder} already: an action kind has one owner.`
}

/**
 * Why `owner`, whose manifest declares the action kinds `declared`, may not register the action
 * kind `kind`: an action kind is global, so a plugin lists each one it registers in its manifest
 * (`actionKinds`), where the web side and the architecture rules read them too. The core's own
 * kinds are registered by the core, which has no manifest.
 */
export const undeclaredActionKindProblem = (
  owner: string,
  kind: string,
  declared: ReadonlyArray<string>,
): string | null =>
  declared.includes(kind)
    ? null
    : `The action kind "${kind}" is registered by ${owner}, whose manifest does not declare it: list it in "actionKinds" of its daive-plugin.json.`

/**
 * Why `owner` may not declare the action kinds `declared` in its manifest, given who declares each
 * kind now: one name, one owner, and a name that a registration could take.
 */
export const declaredActionKindsProblem = (
  owner: string,
  declared: ReadonlyArray<string>,
  holders: ReadonlyMap<string, string>,
): string | null => {
  for (const [index, kind] of declared.entries()) {
    const named = localNameProblem(owner, kind, "action kind")
    if (named !== null) return named
    if (declared.indexOf(kind) !== index) {
      return `The manifest of ${owner} declares the action kind "${kind}" twice.`
    }
    const holder = holders.get(kind)
    if (holder !== undefined && holder !== owner) {
      return `The action kind "${kind}" is declared by ${owner} and by ${holder}: an action kind has one owner.`
    }
  }
  return null
}

/** The effects an operation or a function may declare: a read, or a write, which asks. */
const OPERATION_EFFECTS: ReadonlyArray<unknown> = ["read", "write"]

/**
 * Why `owner` may not register the operation `operation` (local id, local kind, effect), given the
 * whole ids registered and the target kinds registered now (whole names). An operation is on a kind
 * of its own plugin, which it names by its local name. Its effect is checked here, whatever its
 * type said: one that is neither a read nor a write would be taken for a read, which asks nothing.
 * A function is held to the same, `registered` being then the functions' own ids: one of each may
 * have the same name.
 */
export const operationProblem = (
  owner: string,
  operation: { readonly id: string; readonly kind: string; readonly effect: unknown },
  registered: ReadonlySet<string>,
  kinds: ReadonlySet<string>,
  what: "operation" | "function" = "operation",
): string | null => {
  const named = localNameProblem(owner, operation.id, what)
  if (named !== null) return named
  const whole = wholeName(owner, operation.id)
  if (!OPERATION_EFFECTS.includes(operation.effect)) {
    return `The ${what} "${whole}" declares the effect ${JSON.stringify(operation.effect) ?? "undefined"}: its effect is "read" or "write".`
  }
  if (registered.has(whole)) return `The ${what} "${whole}" is registered twice.`
  if (operation.kind.includes(".")) {
    return `The ${what} "${whole}" works on "${operation.kind}": it is on a kind of its own plugin, named by its local name.`
  }
  return kinds.has(wholeName(owner, operation.kind))
    ? null
    : `The ${what} "${whole}" works on "${operation.kind}", a target kind ${owner} did not register.`
}

/**
 * Why `owner` may not publish targets of its kind `kind` (local name), given the target kinds
 * registered and those published now (whole names).
 */
export const publishProblem = (
  owner: string,
  kind: string,
  kinds: ReadonlySet<string>,
  published: ReadonlySet<string>,
): string | null => {
  const named = localNameProblem(owner, kind, "target kind")
  if (named !== null) return named
  const whole = wholeName(owner, kind)
  if (!kinds.has(whole)) {
    return `${owner} publishes targets of "${kind}", a target kind it did not register.`
  }
  return published.has(whole) ? `The targets of "${whole}" are published twice.` : null
}

const CORE_RELATION_NAMES: ReadonlyArray<string> = Object.values(CORE_RELATIONS)

/**
 * Whether `owner` may declare a link of `relation`: one of its own (`<owner>.<name>`, a whole
 * name) or a core relation. Any other is a defect of the plugin: the link is dropped.
 */
export const relationAllowed = (owner: string, relation: string): boolean => {
  if (CORE_RELATION_NAMES.includes(relation)) return true
  const prefix = `${owner}.`
  return relation.startsWith(prefix) && LOCAL_NAME.test(relation.slice(prefix.length))
}
