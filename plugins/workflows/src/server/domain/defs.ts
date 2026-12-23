import {
  type ActionDef,
  type CatalogSnapshot,
  type Effects,
  type FieldType,
  fingerprint,
  type Issue,
  issueOf,
  launchableIn,
  literal,
  movedIn,
  namedSchemasOf,
  type OutputSpec,
  type ProjectVariable,
  parseSubjectKey,
  type Text,
  variablesNamed,
} from "@daive/sdk/contracts"
import { Stream } from "effect"
import { WorkflowsMessages } from "../../messages.ts"
import { issuesOf } from "../../shared/check.ts"
import {
  allSteps,
  followDocument,
  LIMITS,
  typesOf,
  type WorkflowDocument,
} from "../../shared/document.ts"
import { knownAtEnd, knownRef, loneRef, variablesUsed } from "../../shared/refs.ts"
import type { WorkflowEntry } from "../../shared/rpcs.ts"

/** The kind of action of the workflows: `workflow:<name>`. */
export const WORKFLOW_KIND = "workflow"

/** What an action's name may be: the name of a workflow's file. */
export const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/

/** A file of the workflows' folder, read. */
export interface WorkflowFile {
  /** Its name without `.json`. */
  readonly name: string
  readonly file: string
  /** The fingerprint of its text. */
  readonly digest: string
  readonly updatedAt: number
  /** Its document, or `null` when it does not read as one (`unreadable` says why). */
  readonly document: WorkflowDocument | null
  readonly unreadable: string | null
}

/** A workflow as the list shows it and the catalog launches it: `def` is `null` when it is not one. */
export interface WorkflowDef {
  readonly entry: WorkflowEntry
  readonly def: ActionDef | null
}

const RANK: Readonly<Record<Effects, number>> = { read: 0, local: 1, external: 2 }

/** The strongest effect of its steps: an action's own; a function's write and any code are `external`. */
export const effectsOf = (document: WorkflowDocument, catalog: CatalogSnapshot): Effects => {
  let strongest: Effects = "read"
  for (const { step } of allSteps(document.steps)) {
    let effect: Effects = "read"
    if (step.kind === "action") {
      const subject = parseSubjectKey(step.action)
      effect = (subject === null ? null : launchableIn(catalog, subject))?.effects ?? "read"
    } else if (step.kind === "function") {
      const fn = catalog.functions.find((one) => one.id === step.function)
      effect = fn?.effect === "write" ? "external" : "read"
    } else if (step.kind === "code") {
      // My code may do anything: nothing says it only reads.
      effect = "external"
    }
    if (RANK[effect] > RANK[strongest]) strongest = effect
  }
  return strongest
}

/**
 * The outputs a workflow declares, typed by what their references read once every step is done:
 * never required (a step in an `if` may give nothing), of the trust of what they read.
 */
export const outputsOf = (
  document: WorkflowDocument,
  catalog: CatalogSnapshot,
): ReadonlyArray<OutputSpec> => {
  const end = knownAtEnd(document, catalog)
  return Object.entries(document.outputs ?? {}).flatMap(([name, given]): Array<OutputSpec> => {
    const lone = loneRef(given)
    const known = lone === null ? null : knownRef(end, lone)
    const type: FieldType | null = lone === null ? "text" : (known?.type ?? null)
    if (type === null) return []
    return [
      {
        name,
        type,
        label: literal(name),
        description: name,
        required: false,
        trust: known?.trust ?? "own",
      },
    ]
  })
}

/** The variables of the project `document` uses, as they are now. */
export const usedOf = (
  document: WorkflowDocument,
  catalog: CatalogSnapshot,
): ReadonlyArray<ProjectVariable> =>
  variablesNamed(
    catalog.variables,
    variablesUsed(
      document,
      catalog.variables.map((one) => one.name),
    ),
  )

/** The actions a workflow calls, by subject key, in order, each once. */
const callsOf = (document: WorkflowDocument): ReadonlyArray<string> => [
  ...new Set(
    allSteps(document.steps).flatMap(({ step }) => (step.kind === "action" ? [step.action] : [])),
  ),
]

/** The workflow a subject key names (`workflow:<name>`), or `null`. */
const workflowOf = (key: string): string | null => {
  const subject = parseSubjectKey(key)
  return subject?.kind === WORKFLOW_KIND ? subject.name : null
}

/**
 * The digest of each workflow: of its file and of the actions it calls, sub-workflows included,
 * computed as a fixed point bounded by `LIMITS.nesting` (a cycle stops there). A sub-workflow's is
 * the one computed here, never the catalog's, which this very digest feeds.
 */
const digestsOf = (
  files: ReadonlyArray<WorkflowFile>,
  catalog: CatalogSnapshot,
): ReadonlyMap<string, string> => {
  const ofOther = (key: string): string => {
    const subject = parseSubjectKey(key)
    return (subject === null ? null : launchableIn(catalog, subject))?.digest ?? "gone"
  }
  let digests = new Map<string, string>()
  for (let round = 0; round <= LIMITS.nesting; round++) {
    const next = new Map<string, string>()
    for (const file of files) {
      const calls = file.document === null ? [] : callsOf(file.document)
      next.set(
        file.name,
        fingerprint([
          file.digest,
          // The core says those of a workflow it launches; here, those of one another calls.
          ...(file.document === null ? [] : usedOf(file.document, catalog))
            .filter((one) => !one.approved)
            .map((one) => one.digest),
          ...(file.document === null ? [] : movedIn(typesOf(file.document))),
          ...calls.map((key) => {
            const sub = workflowOf(key)
            return sub === null
              ? ofOther(key)
              : `${key}@${digests.get(sub) ?? (round === 0 ? "" : "gone")}`
          }),
        ]),
      )
    }
    digests = next
  }
  return digests
}

/** Whether the workflow `from` comes back to `to` through the workflows it calls. */
const reaches = (
  calls: ReadonlyMap<string, ReadonlyArray<string>>,
  from: string,
  to: string,
): boolean => {
  const seen = new Set<string>()
  const stack = [from]
  while (stack.length > 0) {
    const one = stack.pop() ?? ""
    if (one === to) return true
    if (seen.has(one)) continue
    seen.add(one)
    stack.push(...(calls.get(one) ?? []))
  }
  return false
}

/** The `cycle` issues of `document`: each step that calls a workflow that comes back to it. */
const cyclesOf = (
  name: string,
  document: WorkflowDocument,
  calls: ReadonlyMap<string, ReadonlyArray<string>>,
): ReadonlyArray<Issue> =>
  allSteps(document.steps).flatMap(({ step, at }) => {
    if (step.kind !== "action") return []
    const sub = workflowOf(step.action)
    // Calling itself is `issuesOf`'s to say.
    if (sub === null || sub === name || !reaches(calls, sub, name)) return []
    return [issueOf(WorkflowsMessages.text("issue.cycle", { action: step.action }), `${at}.action`)]
  })

const entryBase = (file: WorkflowFile) => ({
  name: file.name,
  digest: file.digest,
  file: file.file,
  updatedAt: file.updatedAt,
  draft: null,
  lastCostUsd: null,
})

/**
 * The workflows of the files, each with its problems (`issuesOf`, a `cycle` through other
 * workflows, a file that is not one) and, when it has a name an action may have, its definition:
 * its label, inputs, bindings and placement as written, its outputs typed by what they read, the
 * strongest effect of its steps, exclusive unless `shared`, and a digest that changes when its file
 * or an action it calls does. Each follows the schemas it refers to, as the catalog has them. Pure.
 */
export const defsOf = (
  read: ReadonlyArray<WorkflowFile>,
  catalog: CatalogSnapshot,
): ReadonlyArray<WorkflowDef> => {
  const schemas = namedSchemasOf(catalog)
  const files = read.map((file) =>
    file.document === null ? file : { ...file, document: followDocument(file.document, schemas) },
  )
  const text = WorkflowsMessages.text
  const digests = digestsOf(files, catalog)
  const calls = new Map(
    files.map((file) => [
      file.name,
      file.document === null
        ? []
        : callsOf(file.document).flatMap((key) => {
            const sub = workflowOf(key)
            return sub === null ? [] : [sub]
          }),
    ]),
  )
  return files.map((file): WorkflowDef => {
    const base = entryBase(file)
    const named: ReadonlyArray<Issue> = NAME.test(file.name)
      ? []
      : [issueOf(text("issue.fileName", { name: file.name }))]
    if (file.document === null) {
      const why: Text = text("issue.unreadable", { reason: file.unreadable ?? "" })
      return { entry: { ...base, document: null, issues: [...named, issueOf(why)] }, def: null }
    }
    const document = file.document
    const issues = [
      ...named,
      ...issuesOf(file.name, document, catalog),
      ...cyclesOf(file.name, document, calls),
    ]
    const entry: WorkflowEntry = { ...base, document, issues }
    if (named.length > 0) return { entry, def: null }
    const variables = variablesUsed(
      document,
      catalog.variables.map((one) => one.name),
    )
    const def: ActionDef = {
      name: file.name,
      label: literal(document.label.trim() === "" ? file.name : document.label),
      description: literal(document.description ?? ""),
      inputs: document.inputs ?? [],
      outputs: outputsOf(document, catalog),
      bindings: document.bindings ?? [],
      ...(document.placement === undefined ? {} : { placement: document.placement }),
      ...(document.workspaces === undefined ? {} : { workspaces: document.workspaces }),
      ...(document.inMenus === undefined ? {} : { inMenus: document.inMenus }),
      effects: effectsOf(document, catalog),
      ...(document.shared === true ? {} : { exclusive: true }),
      ...(variables.length === 0 ? {} : { variables }),
      issues,
      digest: digests.get(file.name) ?? file.digest,
    }
    return { entry, def }
  })
}

/** What two lists of workflows tell alike: the same entries and the same definitions. */
const signatureOf = (defs: ReadonlyArray<WorkflowDef>): string => JSON.stringify(defs)

/**
 * The workflows, again whenever the files or the catalog change, told only when that changes them:
 * the catalog the definitions feed comes back here, and two workflows that call each other do not
 * turn round.
 */
export const defsChanges = <E, R>(
  files: Stream.Stream<ReadonlyArray<WorkflowFile>, E, R>,
  catalog: Stream.Stream<CatalogSnapshot, E, R>,
): Stream.Stream<ReadonlyArray<WorkflowDef>, E, R> =>
  Stream.zipLatest(files, catalog).pipe(
    Stream.map(([read, snapshot]) => defsOf(read, snapshot)),
    Stream.changesWith((a, b) => signatureOf(a) === signatureOf(b)),
  )
