import {
  CORE_RELATIONS,
  type Link,
  type LinkCertainty,
  type TargetRef,
  type TargetSnapshot,
  targetKey,
  WORKSPACE_KIND,
  WORKTREE_KIND,
  worktreeId,
} from "@daive/sdk/contracts"
import { CORE_OWNER } from "./registryChecks.ts"

/** A link a kind declared from one of its entities, its other end already a ref. */
export interface DeclaredLink {
  readonly relation: string
  readonly to: TargetRef
  readonly certainty: LinkCertainty
}

/** A target a plugin publishes, as the index reads it. */
export interface PublishedTarget {
  readonly snapshot: TargetSnapshot
  /** The plugin that published it (`core` for the core's kinds). */
  readonly source: string
  readonly declared: ReadonlyArray<DeclaredLink>
}

/** What a run produced, and from what (its targets, and its worktree when it has one). */
export interface ProducedBy {
  readonly run: string
  readonly from: ReadonlyArray<TargetRef>
  readonly produced: ReadonlyArray<TargetRef>
}

/** The worktree target of `workspace` on `branch` (`<workspace>:<branch>`). */
export const worktreeRef = (workspace: string, branch: string): TargetRef => ({
  kind: WORKTREE_KIND,
  id: worktreeId(workspace, branch),
})

const sameRef = (a: TargetRef, b: TargetRef) => a.kind === b.kind && a.id === b.id

/**
 * Every link of what is published and of what runs produced, in a stable order: a pure function
 * of its inputs, so that a publication or a run replaces the links it gave before by being given
 * again.
 *
 * 1. `in`: a published target whose `workspaceFor` gave `Found` → that workspace.
 * 2. Declared: each `TargetKind.links` declaration, its other end resolved by the caller.
 * 3. `produced`: each of a run's sources → each target it produced, with `run`.
 */
export const linksOf = (
  published: ReadonlyArray<PublishedTarget>,
  produced: ReadonlyArray<ProducedBy>,
): ReadonlyArray<Link> => {
  const links: Array<Link> = []
  const seen = new Set<string>()
  const add = (link: Link) => {
    if (sameRef(link.from, link.to)) return
    const key = `${targetKey(link.from)}>${link.relation}>${targetKey(link.to)}>${link.run ?? ""}`
    if (seen.has(key)) return
    seen.add(key)
    links.push(link)
  }

  for (const { snapshot, source, declared } of published) {
    const where = snapshot.workspace
    if (where._tag === "Found") {
      add({
        from: snapshot.ref,
        to: { kind: WORKSPACE_KIND, id: where.workspace },
        relation: CORE_RELATIONS.in,
        certainty: "certain",
        source,
      })
    }
    for (const link of declared) {
      add({
        from: snapshot.ref,
        to: link.to,
        relation: link.relation,
        certainty: link.certainty,
        source,
      })
    }
  }

  for (const { run, from, produced: made } of produced) {
    for (const source of from) {
      for (const to of made) {
        add({
          from: source,
          to,
          relation: CORE_RELATIONS.produced,
          certainty: "certain",
          source: CORE_OWNER,
          run,
        })
      }
    }
  }
  return links
}

/** The links of `ref`, both directions. */
export const linksTouching = (links: ReadonlyArray<Link>, ref: TargetRef): ReadonlyArray<Link> =>
  links.filter((link) => sameRef(link.from, ref) || sameRef(link.to, ref))

/**
 * The published targets linked `in` `workspace`, by kind in the order they were published: the
 * sections of its page. Its worktrees are not among them: the page lists them in a panel of its
 * own.
 */
export const publishedIn = (
  published: ReadonlyArray<PublishedTarget>,
  workspace: string,
): ReadonlyArray<TargetSnapshot> =>
  published
    .map(({ snapshot }) => snapshot)
    .filter(
      (snapshot) =>
        snapshot.ref.kind !== WORKSPACE_KIND &&
        snapshot.ref.kind !== WORKTREE_KIND &&
        snapshot.workspace._tag === "Found" &&
        snapshot.workspace.workspace === workspace,
    )
