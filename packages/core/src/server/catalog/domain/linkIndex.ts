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

/** A kind that reads the ids of its targets in branch names (`TargetKind.mentions`). */
export interface Mentioner {
  /** Its whole name: the kind of the targets it names. */
  readonly kind: string
  /** The plugin that registered it: the source of the links it guesses. */
  readonly source: string
  readonly mentions: (branch: string) => ReadonlyArray<string>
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
 * 4. `mentions`: a published target with a branch → each target of another kind whose
 *    `mentions` finds it in that branch, `guessed`. A kind's own branches are not mentions of it
 *    (an issue's branch names that issue), and a `mentions` that throws finds nothing.
 */
export const linksOf = (
  published: ReadonlyArray<PublishedTarget>,
  produced: ReadonlyArray<ProducedBy>,
  mentioners: ReadonlyArray<Mentioner> = [],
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
  if (mentioners.length > 0) {
    // Many targets share a branch name's reading: each is read once per kind.
    const read = new Map<string, ReadonlyArray<string>>()
    const mentioned = (mentioner: Mentioner, branch: string) => {
      const key = `${mentioner.kind}>${branch}`
      const known = read.get(key)
      if (known !== undefined) return known
      let ids: ReadonlyArray<string>
      try {
        ids = mentioner.mentions(branch)
      } catch {
        ids = []
      }
      read.set(key, ids)
      return ids
    }
    for (const { snapshot } of published) {
      const branch = snapshot.branch
      if (branch === null || branch === "") continue
      for (const mentioner of mentioners) {
        if (mentioner.kind === snapshot.ref.kind) continue
        for (const id of mentioned(mentioner, branch)) {
          add({
            from: snapshot.ref,
            to: { kind: mentioner.kind, id },
            relation: CORE_RELATIONS.mentions,
            certainty: "guessed",
            source: mentioner.source,
          })
        }
      }
    }
  }
  return links
}

/** A link seen from one of its ends: the other end, and its snapshot when it is published. */
export interface EndOfLink {
  readonly link: Link
  readonly other: TargetRef
  readonly held: TargetSnapshot | undefined
}

/**
 * The other ends of the links of every target of `kind`, by that target's id, in the index's
 * order: read from the links and the published targets only. A link between two targets of
 * `kind` counts for both.
 */
export const endsOfKind = (
  links: ReadonlyArray<Link>,
  published: ReadonlyArray<PublishedTarget>,
  kind: string,
): ReadonlyMap<string, ReadonlyArray<EndOfLink>> => {
  const held = new Map(published.map(({ snapshot }) => [targetKey(snapshot.ref), snapshot]))
  const ends = new Map<string, Array<EndOfLink>>()
  const put = (id: string, link: Link, other: TargetRef) => {
    const end: EndOfLink = { link, other, held: held.get(targetKey(other)) }
    const known = ends.get(id)
    if (known === undefined) ends.set(id, [end])
    else known.push(end)
  }
  for (const link of links) {
    if (link.from.kind === kind) put(link.from.id, link, link.to)
    if (link.to.kind === kind) put(link.to.id, link, link.from)
  }
  return ends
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
