import { type Link, type LinkedEnd, literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, Fiber, Scope, Stream, SubscriptionRef } from "effect"
import { TestClock } from "effect/testing"
import {
  endsOfKind,
  linksOf,
  type Mentioner,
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

/** Reads `T-<n>` in a branch, as an issue tracker's kind would: `feature/t-31-login` → `T-31`. */
const tracker = (source = "tracker"): Mentioner => ({
  kind: ISSUE,
  source,
  mentions: (branch) => [...branch.matchAll(/\bt-(\d+)\b/gi)].map((match) => `T-${match[1]}`),
})

describe("mentions", () => {
  it("links a target whose branch names another kind's target, as a guess", () => {
    const links = linksOf(
      [
        published(MR, "42", { branch: "feature/t-31-login" }),
        published("worktree", "api:t-31", { branch: "t-31" }, "core"),
        published(MR, "43", { branch: "main" }),
        published(MR, "44", {}),
      ],
      [],
      [tracker()],
    )
    assert.deepStrictEqual(links.map(show), [
      `${MR}:42 mentions ${ISSUE}:T-31 [tracker]`,
      `worktree:api:t-31 mentions ${ISSUE}:T-31 [tracker]`,
    ])
    assert.isTrue(links.every((link) => link.certainty === "guessed"))
  })

  it("reads no mention of a kind in its own branches, and none from a reading that throws", () => {
    const own = linksOf(
      [published(ISSUE, "T-31", { branch: "t-31-login" }, "tracker")],
      [],
      [tracker()],
    )
    assert.deepStrictEqual(own, [])
    const broken: Mentioner = {
      kind: ISSUE,
      source: "tracker",
      mentions: () => {
        throw new Error("boom")
      },
    }
    assert.deepStrictEqual(linksOf([published(MR, "42", { branch: "t-1" })], [], [broken]), [])
  })
})

describe("endsOfKind", () => {
  it("gives each target of a kind the other ends of its links, published or not", () => {
    const mr = published(MR, "42", { branch: "t-31" })
    const issue: PublishedTarget = {
      ...published(ISSUE, "T-1", {}, "tracker"),
      declared: [
        { relation: "tracker.blocks", to: ref(ISSUE, "T-2"), certainty: "certain" },
        { relation: "tracker.attached", to: ref(MR, "42"), certainty: "certain" },
      ],
    }
    const all = [mr, issue]
    const ends = endsOfKind(linksOf(all, [], [tracker()]), all, ISSUE)
    const seen = (id: string) =>
      (ends.get(id) ?? []).map(
        (end) =>
          `${end.link.relation} ${end.other.kind}:${end.other.id}${end.held === undefined ? "" : " (held)"}`,
      )
    assert.deepStrictEqual(seen("T-1"), [
      `tracker.blocks ${ISSUE}:T-2`,
      `tracker.attached ${MR}:42 (held)`,
    ])
    // Both ends of a link between two issues have it.
    assert.deepStrictEqual(seen("T-2"), [`tracker.blocks ${ISSUE}:T-1 (held)`])
    assert.deepStrictEqual(seen("T-31"), [`mentions ${MR}:42 (held)`])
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

  it.live("guesses a link from a published target whose branch a kind's mentions read", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const links = yield* Links
        yield* catalog.registerTargetKind("forge", itemKind("forge", "merge_request"))
        const plugin = yield* Scope.make()
        yield* catalog
          .registerTargetKind(
            "tracker",
            itemKind("tracker", "issue", { mentions: tracker().mentions }),
          )
          .pipe(Scope.provide(plugin))
        yield* catalog.publish(
          "forge",
          "merge_request",
          Stream.make([{ id: "42", branch: "t-31-login" }]),
        )
        const found = yield* eventually(links.of(ref(ISSUE, "T-31")), (all) => all.length > 0)
        assert.deepStrictEqual(
          found.map((link) => [show(link), link.certainty]),
          [[`${MR}:42 mentions ${ISSUE}:T-31 [tracker]`, "guessed"]],
        )
        // The kind gone, its guesses go with it.
        yield* Scope.close(plugin, Exit.void)
        assert.deepStrictEqual(yield* links.of(ref(ISSUE, "T-31")), [])
      }).pipe(Effect.scoped),
    ),
  )

  it.live(
    "tries again an address nobody parsed once a kind that parses it registers, once an hour",
    () =>
      withCatalog(() =>
        Effect.gen(function* () {
          const catalog = yield* Catalog
          const links = yield* Links
          let parsed = 0
          yield* catalog.registerTargetKind("tracker", itemKind("tracker", "issue"))
          const issue: Item = {
            id: "T-1",
            links: [
              { relation: "tracker.attached", to: { reference: `${MR}:42` }, certainty: "certain" },
            ],
          }
          yield* catalog.publish("tracker", "issue", Stream.make([issue]))
          yield* eventually(catalog.publishedOf(ISSUE), (all) => all.length === 1)
          assert.deepStrictEqual(yield* links.of(ref(ISSUE, "T-1")), [])

          // The kind that knows the address registers after: the link appears.
          const forge = itemKind("forge", "merge_request")
          yield* catalog.registerTargetKind("forge", {
            ...forge,
            parse: (text) =>
              Effect.suspend(() => {
                parsed += 1
                return forge.parse?.(text) ?? Effect.succeed(null)
              }),
          })
          const found = yield* eventually(links.of(ref(ISSUE, "T-1")), (all) => all.length > 0)
          assert.deepStrictEqual(found.map(show), [
            `${ISSUE}:T-1 tracker.attached ${MR}:42 [tracker]`,
          ])
          assert.strictEqual(parsed, 1)
        }).pipe(Effect.scoped),
      ),
  )

  it.live("does not try an address nobody parses again within the hour", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const asked: Array<string> = []
        const counting = (plugin: string) => {
          const kind = itemKind(plugin, "thing")
          return {
            ...kind,
            parse: (text: string) =>
              Effect.sync(() => void asked.push(`${plugin} ${text}`)).pipe(Effect.as(null)),
          }
        }
        yield* catalog.registerTargetKind("tracker", itemKind("tracker", "issue"))
        const entities = yield* SubscriptionRef.make<ReadonlyArray<Item>>([
          {
            id: "T-1",
            links: [
              { relation: "tracker.attached", to: { reference: "nobody:7" }, certainty: "certain" },
            ],
          },
        ])
        yield* catalog.publish("tracker", "issue", SubscriptionRef.changes(entities))
        yield* eventually(catalog.publishedOf(ISSUE), (all) => all.length === 1)
        const tried = () => asked.filter((line) => line.endsWith("nobody:7")).length

        // A first kind that parses registers: the address is tried again, once, by every kind.
        yield* catalog.registerTargetKind("one", counting("one"))
        yield* eventually(Effect.sync(tried), (count) => count === 1)
        // A second registers within the hour, and the publication changes: not tried again.
        yield* catalog.registerTargetKind("two", counting("two"))
        yield* SubscriptionRef.set(entities, [
          {
            id: "T-1",
            workspace: "api",
            links: [
              { relation: "tracker.attached", to: { reference: "nobody:7" }, certainty: "certain" },
            ],
          },
        ])
        yield* eventually(catalog.publishedOf(ISSUE), (all) => all[0]?.workspace._tag === "Found")
        yield* Effect.sleep("50 millis")
        assert.deepStrictEqual(asked, ["one nobody:7"])
      }).pipe(Effect.scoped),
    ),
  )

  it.live("reads nothing for a guess, and links it once what it names is held", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const links = yield* Links
        const asked: Array<boolean | undefined> = []
        const held = yield* SubscriptionRef.make<ReadonlyArray<Item>>([{ id: "41" }])
        const forge = itemKind("forge", "merge_request")
        yield* catalog.registerTargetKind("forge", {
          ...forge,
          // As one that holds some of its targets, and would read the others.
          parse: (text, from) =>
            Effect.gen(function* () {
              if (!text.startsWith(MR)) return null
              asked.push(from?.guessed)
              const found = (yield* SubscriptionRef.get(held)).some(
                ({ id }) => text === `${MR}:${id}`,
              )
              return found || from?.guessed !== true ? ref(MR, text.slice(MR.length + 1)) : null
            }),
        })
        yield* catalog.registerTargetKind("tracker", itemKind("tracker", "issue"))
        const attached = { relation: "tracker.attached", to: { reference: `${MR}:42` } } as const
        const guess: Item = { id: "T-1", links: [{ ...attached, certainty: "guessed" }] }
        yield* catalog.publish("tracker", "issue", Stream.make([guess]))
        yield* catalog.publish("forge", "merge_request", SubscriptionRef.changes(held))
        yield* eventually(catalog.publishedOf(MR), (all) => all.length === 1)
        yield* Effect.sleep("50 millis")
        assert.deepStrictEqual(yield* links.of(ref(ISSUE, "T-1")), [])
        assert.isAbove(asked.length, 0)
        assert.isTrue(asked.every((guessed) => guessed === true))

        // The plugin holds it since, for a reason of its own.
        yield* SubscriptionRef.set(held, [{ id: "41" }, { id: "42" }])
        const found = yield* eventually(links.of(ref(ISSUE, "T-1")), (all) => all.length > 0)
        assert.deepStrictEqual(
          found.map((link) => [show(link), link.certainty]),
          [[`${ISSUE}:T-1 tracker.attached ${MR}:42 [tracker]`, "guessed"]],
        )

        // A certain one is asked for as ever, whatever was guessed of it.
        const sure = { ...attached, to: { reference: `${MR}:77` } }
        yield* catalog.registerTargetKind("notes", itemKind("notes", "note"))
        yield* catalog.publish(
          "notes",
          "note",
          Stream.make([
            { id: "n1", links: [{ ...sure, relation: "notes.about", certainty: "guessed" }] },
            { id: "n2", links: [{ ...sure, relation: "notes.about", certainty: "certain" }] },
          ] satisfies ReadonlyArray<Item>),
        )
        yield* eventually(links.of(ref("notes.note", "n2")), (all) => all.length > 0)
        assert.include(asked, false)
      }).pipe(Effect.scoped),
    ),
  )

  it.effect(
    "gives the ends of a kind's links with their traits, again once the index is quiet",
    () =>
      withCatalog(() =>
        Effect.gen(function* () {
          const catalog = yield* Catalog
          const resolved: Array<string> = []
          const stages = [
            {
              id: "review",
              label: literal("Review"),
              rule: literal("r"),
              tone: "neutral",
              trait: "open",
            },
            {
              id: "ready",
              label: literal("Ready"),
              rule: literal("r"),
              tone: "ok",
              trait: "readyToMerge",
            },
            { id: "draft", label: literal("Draft"), rule: literal("r"), tone: "neutral" },
          ] as const
          const mrs = yield* SubscriptionRef.make<ReadonlyArray<Item>>([{ id: "42" }])
          yield* catalog.registerTargetKind(
            "forge",
            itemKind("forge", "merge_request", {
              stages,
              // A branch named `drafted` takes it back to a draft.
              stagesOf: (item) =>
                item.branch === "drafted" ? ["draft"] : ["ready", "review", "draft"],
              resolve: (id) => Effect.sync(() => void resolved.push(id)).pipe(Effect.as({ id })),
              parse: (text) => Effect.sync(() => void resolved.push(text)).pipe(Effect.as(null)),
            }),
          )
          yield* catalog.registerTargetKind("tracker", itemKind("tracker", "issue"))
          yield* catalog.publish("forge", "merge_request", SubscriptionRef.changes(mrs))
          yield* catalog.publish(
            "tracker",
            "issue",
            Stream.make([
              {
                id: "T-1",
                links: [
                  {
                    relation: "tracker.attached",
                    to: { ref: ref(MR, "42") },
                    certainty: "certain",
                  },
                  {
                    relation: "tracker.attached",
                    to: { ref: ref(MR, "77") },
                    certainty: "guessed",
                  },
                ],
              },
            ]),
          )
          const emitted: Array<ReadonlyMap<string, ReadonlyArray<LinkedEnd>>> = []
          const following = yield* Effect.forkChild(
            Stream.runForEach(catalog.linkedOf(ISSUE), (ends) =>
              Effect.sync(() => void emitted.push(ends)),
            ),
          )
          yield* TestClock.adjust("1 second")
          const last = () => emitted.at(-1)?.get("T-1") ?? []
          assert.deepStrictEqual(
            last().map((end) => [
              end.target.ref.id,
              end.relation,
              end.certainty,
              end.target.stages,
              end.traits,
            ]),
            [
              [
                "42",
                "tracker.attached",
                "certain",
                ["ready", "review", "draft"],
                ["readyToMerge", "open"],
              ],
              // Not published: its ref alone, no stages nor traits, and its kind is never asked.
              ["77", "tracker.attached", "guessed", [], []],
            ],
          )
          assert.deepStrictEqual(resolved, [])
          assert.isUndefined(emitted.at(-1)?.get("42"))

          // The merge request changes twice: given again once, when the index is quiet for 300 ms.
          const before = emitted.length
          yield* SubscriptionRef.set(mrs, [{ id: "42", branch: "other" }])
          yield* TestClock.adjust("100 millis")
          yield* SubscriptionRef.set(mrs, [{ id: "42", branch: "drafted" }])
          yield* TestClock.adjust("200 millis")
          assert.strictEqual(emitted.length, before)
          yield* TestClock.adjust("200 millis")
          assert.strictEqual(emitted.length, before + 1)
          assert.deepStrictEqual(
            last().map((end) => [end.target.ref.id, end.target.stages, end.traits]),
            [
              ["42", ["draft"], []],
              ["77", [], []],
            ],
          )
          yield* Fiber.interrupt(following)
        }).pipe(Effect.scoped),
      ),
  )
})
