import {
  type CatalogSnapshot,
  type Launchable,
  needsNoTarget,
  opensSessionOf,
  parseSubjectKey,
  type WorkspaceHint,
} from "@daive/sdk/contracts"

/** What a schedule's check reads of its action. */
export interface ActionInfo {
  /** Whether it opens Claude: what bounds how often it runs. */
  readonly opensSession: boolean
  /** The only workspaces it runs in; absent: in every one. */
  readonly workspaces?: ReadonlyArray<WorkspaceHint> | undefined
  /** It runs without a workspace (`runsAnywhere`). */
  readonly anywhere?: boolean | undefined
}

/** Whether a schedule of `action` needs no workspace: it works in none, and on no target. */
export const runsAnywhere = (
  action: Pick<Launchable, "bindings" | "placement"> | null | undefined,
): boolean => action != null && needsNoTarget(action)

/** What a schedule's check reads of `action`; `null` when it is unknown now. */
export const actionInfoOf = (
  catalog: CatalogSnapshot | null,
  action: string,
): ActionInfo | null => {
  const subject = parseSubjectKey(action)
  if (catalog === null || subject === null) return null
  const known = catalog.launchables.find(
    (one) => one.subject.kind === subject.kind && one.subject.name === subject.name,
  )
  return known === undefined
    ? null
    : {
        opensSession: opensSessionOf(catalog.actionKinds, subject.kind),
        workspaces: known.workspaces,
        anywhere: runsAnywhere(known),
      }
}
