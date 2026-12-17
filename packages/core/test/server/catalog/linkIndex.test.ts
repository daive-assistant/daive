import type { Link } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, Scope, Stream } from "effect"
import {
  linksOf,
  type PublishedTarget,
  publishedIn,
} from "../../../src/server/catalog/domain/linkIndex.ts"
import { Catalog, Links } from "../../../src/server/catalog/index.ts"
import { eventually } from "../../helpers.ts"
import { type Item, itemKind, ref, withCatalog } from "./catalogKit.ts"

const MR = "forge.merge_request"
const ISSUE = "tracker.issue"

const show = (link: Link) =>
  `${link.from.kind}:${link.from.id} ${link.relation} ${link.to.kind}:${link.to.id}${link.run === undefined ? "" : ` (${link.run})`} [${link.source}]`

const published = (
  kind: string,
  id: string,
  where: { readonly workspace?: string; readonly branch?: string; readonly checkout?: boolean },
  source = "forge",
): PublishedTarget => ({
  snapshot: {
    ref: ref(kind, id),
    label: id,
    title: id,
    url: null,
    href: null,
    stages: [],
    name: id,
    branch: where.branch ?? null,
    values: {},
    workspace:
      where.workspace === undefined
        ? { _tag: "Nowhere", reason: { literal: "nowhere" } }
        : {
            _tag: "Found",
            workspace: where.workspace,
            ...(where.checkout === true && where.branch !== undefined
              ? { checkout: { _tag: "Existing", branch: where.branch, path: `/w/${id}` } }
              : {}),
          },
    readAt: 0,
  },
  source,
  declared: [],
})

describe("linksOf", () => {
  it("links a target `in` the workspace its kind found", () => {
    const links = linksOf([published(MR, "42", { workspace: "api" })], [])
    assert.deepStrictEqual(links.map(show), [`${MR}:42 in workspace:api [forge]`])
  })

  it("links what a kind declared, once", () => {
    const issue: PublishedTarget = {
      ...published(ISSUE, "T-1", {}, "tracker"),
      declared: [
        { relation: "tracker.attached", to: ref(MR, "42"), certainty: "certain" },
        { relation: "tracker.attached", to: ref(MR, "42"), certainty: "certain" },
      ],
    }
    assert.deepStrictEqual(linksOf([issue], []).map(show), [
      `${ISSUE}:T-1 tracker.attached ${MR}:42 [tracker]`,
    ])
  })

  it("gives a workspace's page the targets in it, not itself nor its worktrees", () => {
    const shown = publishedIn(
      [
        published("workspace", "api", { workspace: "api" }, "core"),
        published("worktree", "api:x", { workspace: "api", branch: "x", checkout: true }, "core"),
        published(MR, "42", { workspace: "api" }),
        published(MR, "43", { workspace: "web" }),
      ],
      "api",
    )
    assert.deepStrictEqual(
      shown.map((snapshot) => `${snapshot.ref.kind}:${snapshot.ref.id}`),
      [`${MR}:42`],
    )
  })

  it("links what a run worked on to what it produced", () => {
    const links = linksOf(
      [],
      [
        {
          run: "run-1",
          from: [ref(ISSUE, "T-1"), ref("worktree", "api:t-1")],
          produced: [ref(MR, "42")],
        },
      ],
    )
    assert.deepStrictEqual(links.map(show), [
      `${ISSUE}:T-1 produced ${MR}:42 (run-1) [core]`,
      `worktree:api:t-1 produced ${MR}:42 (run-1) [core]`,
    ])
  })
})

describe("the Links service, fed by the catalog", () => {
  it.live("resolves a declared reference through the owning kind's parse", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const links = yield* Links
        yield* catalog.registerTargetKind("forge", itemKind("forge", "merge_request"))
        yield* catalog.registerTargetKind("tracker", itemKind("tracker", "issue"))
        const issue: Item = {
          id: "T-1",
          links: [
            { relation: "tracker.attached", to: { reference: `${MR}:42` }, certainty: "certain" },
            { relation: "tracker.attached", to: { reference: "nothing" }, certainty: "guessed" },
          ],
        }
        yield* catalog.publish("tracker", "issue", Stream.make([issue]))
        const found = yield* eventually(links.of(ref(MR, "42")), (all) => all.length > 0)
        assert.deepStrictEqual(found.map(show), [
          `${ISSUE}:T-1 tracker.attached ${MR}:42 [tracker]`,
        ])
        const linked = yield* catalog.linked(ref(ISSUE, "T-1"))
        assert.deepStrictEqual(
          linked.map(({ other }) => other.label),
          [`${MR}:42`],
        )
      }).pipe(Effect.scoped),
    ),
  )

  it.live("drops a declared link of a relation outside its plugin's namespace", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const links = yield* Links
        yield* catalog.registerTargetKind("tracker", itemKind("tracker", "issue"))
        yield* catalog.publish(
          "tracker",
          "issue",
          Stream.make([
            {
              id: "T-1",
              workspace: "api",
              links: [
                { relation: "forge.attached", to: { ref: ref(MR, "42") }, certainty: "certain" },
                {
                  relation: "tracker.blocks",
                  to: { ref: ref(ISSUE, "T-2") },
                  certainty: "certain",
                },
              ],
            },
          ]),
        )
        const found = yield* eventually(links.of(ref(ISSUE, "T-1")), (all) => all.length > 0)
        assert.deepStrictEqual(found.map(show), [
          `${ISSUE}:T-1 in workspace:api [tracker]`,
          `${ISSUE}:T-1 tracker.blocks ${ISSUE}:T-2 [tracker]`,
        ])
      }).pipe(Effect.scoped),
    ),
  )

  it.live("replaces a publication's links, and drops an unloaded plugin's", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const links = yield* Links
        yield* catalog.registerTargetKind("forge", itemKind("forge", "merge_request"))
        const plugin = yield* Scope.make()
        yield* catalog
          .publish(
            "forge",
            "merge_request",
            Stream.concat(
              Stream.make([{ id: "42", workspace: "api" }]),
              Stream.fromEffect(
                Effect.as(Effect.sleep("100 millis"), [{ id: "42", workspace: "web" }]),
              ),
            ),
          )
          .pipe(Scope.provide(plugin))
        const target = ref(MR, "42")
        const first = yield* eventually(links.of(target), (all) => all.length > 0)
        assert.deepStrictEqual(first.map(show), [`${MR}:42 in workspace:api [forge]`])
        const sections = yield* catalog.related("api").pipe(Stream.runHead)
        assert.deepStrictEqual(
          sections._tag === "Some" ? sections.value.map((it) => [it.kind, it.targets.length]) : [],
          [[MR, 1]],
        )
        const moved = yield* eventually(links.of(target), (all) =>
          all.some((link) => link.to.id === "web"),
        )
        assert.deepStrictEqual(moved.map(show), [`${MR}:42 in workspace:web [forge]`])
        yield* Scope.close(plugin, Exit.void)
        assert.deepStrictEqual(yield* links.of(target), [])
        assert.deepStrictEqual(yield* catalog.publishedOf(MR), [])
      }).pipe(Effect.scoped),
    ),
  )

  it.live("keeps produced links per run, and drops them with it", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const links = yield* Links
        const mr = ref(MR, "42")
        yield* links.putProduced("run-1", [ref("workspace", "api")], mr)
        yield* links.putProduced("run-1", [ref("workspace", "api")], mr)
        assert.deepStrictEqual((yield* links.of(mr)).map(show), [
          `workspace:api produced ${MR}:42 (run-1) [core]`,
        ])
        yield* links.dropProduced("run-1")
        assert.deepStrictEqual(yield* links.of(mr), [])
      }),
    ),
  )
})
