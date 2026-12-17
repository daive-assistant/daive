import { defineMessages } from "../../i18n/index.ts"

/**
 * Words of targets every kind shares, namespace `core.targets`: the labels of the built-in fields
 * and of the core kinds `workspace` and `worktree` (`coreKinds.ts`), why a target could not be
 * read, and why an operation on one is refused.
 */
export const TargetsMessages = defineMessages("core.targets", {
  en: {
    unknownView: "This view no longer exists.",
    "field.label": "Reference",
    "field.title": "Title",
    "field.url": "Link",
    "field.name": "Name",
    "field.branch": "Branch",
    "kind.workspace": "Workspace",
    "kind.workspaces": "Workspaces",
    "kind.worktree": "Worktree",
    "kind.worktrees": "Worktrees",
    "field.id": "ID",
    "field.path": "Folder",
    "field.remote": "Remote",
    "field.defaultBranch": "Default branch",
    "field.kind": "Kind",
    "field.workspace": "Workspace",
    "field.ahead": "Commits ahead",
    "field.behind": "Commits behind",
    "field.dirty": "Changed files",
    "field.owned": "Created by Daive",
    unknownKind: "No plugin of this project knows this kind of target.",
    timedOut: "Its source did not answer within 15 seconds.",
    operationUnknown: (p: { id: string }) =>
      `No plugin of this project offers the operation ${p.id}.`,
    operationTargetNeeded: (p: { kind: string }) =>
      `This operation needs a target of kind ${p.kind}.`,
    operationTargetUnknown: (p: { kind: string }) =>
      `This target is not a target of kind ${p.kind}.`,
    operationNoTarget: "This operation takes no target.",
    operationTargetGone: (p: { id: string }) =>
      `The target ${p.id} could not be read: it may be gone, or its source did not answer.`,
    operationInputMissing: (p: { name: string }) => `The input ${p.name} is required.`,
    operationInputInvalid: (p: { name: string }) =>
      `The input ${p.name} does not have the expected type.`,
    operationTimedOut: "The operation did not answer within 30 seconds.",
    operationUnattended: "A write never leaves a run without me.",
    operationCancelled: "Cancelled by me.",
    operationUnprepared:
      "Daive could not prepare this operation: its target or its values do not fit.",
  },
})
