import {
  type CatalogSnapshot,
  type Launchable,
  launchableOfAction,
  literal,
  type NamedSchema,
  referenceTo,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import type { WorkflowDocument } from "../../shared/document.ts"
import { catalog, MR } from "../../shared/testFixtures.ts"
import { defsChanges, defsOf, WORKFLOW_KIND, type WorkflowFile } from "./defs.ts"

const fileOf = (name: string, document: WorkflowDocument | null, digest = name): WorkflowFile => ({
  name,
  file: `/p/workflows/${name}.json`,
  digest,
  updatedAt: 0,
  document,
  unreadable: document === null ? "not JSON" : null,
})

const calling = (action: string): WorkflowDocument => ({
  version: 1,
  label: action,
  bindings: [{ kind: MR }],
  steps: [{ id: "call", kind: "action", action }],
})

/** The catalog with the workflows of `files` as the core would list them after `defsOf`. */
const fedBack = (base: CatalogSnapshot, files: ReadonlyArray<WorkflowFile>): CatalogSnapshot => {
  const defs = defsOf(files, base).flatMap((one) => (one.def === null ? [] : [one.def]))
  const others = base.launchables.filter((one) => one.subject.kind !== WORKFLOW_KIND)
  return {
    ...base,
    launchables: [...others, ...defs.map((def) => launchableOfAction(WORKFLOW_KIND, def))],
  }
}

const codes = (files: ReadonlyArray<WorkflowFile>, snapshot: CatalogSnapshot) =>
  Object.fromEntries(
    defsOf(files, snapshot).map((one) => [one.entry.name, one.entry.issues.map((i) => i.code)]),
  )

const withoutWorkflows: CatalogSnapshot = {
  ...catalog,
  launchables: catalog.launchables.filter((one) => one.subject.kind !== WORKFLOW_KIND),
  unlisted: [],
  schemas: [],
  variables: [],
}

describe("defsOf", () => {
  it("changes with a value I did not approve, through the workflows it calls too", () => {
    const reading = calling("agent:review")
    const inner: WorkflowDocument = {
      ...reading,
      steps: [{ id: "call", kind: "ask", question: "{{ vars.team }}" }],
    }
    const files = [fileOf("inner", inner), fileOf("outer", calling("workflow:inner"))]
    const digestsWith = (approved: boolean) =>
      defsOf(files, {
        ...withoutWorkflows,
        variables: [
          { name: "team", description: "", type: "string", value: "a", approved, digest: "v" },
        ],
      }).map((one) => one.def?.digest)
    const [innerMine, outerMine] = digestsWith(true)
    const [innerPulled, outerPulled] = digestsWith(false)
    expect(innerPulled).not.toBe(innerMine)
    expect(outerPulled).not.toBe(outerMine)
    expect(digestsWith(true)).toEqual([innerMine, outerMine])
  })

  it("follows the schemas it refers to, wherever they are, and its digest says they changed", () => {
    const level: NamedSchema = {
      name: "schemas.level",
      plugin: "core",
      label: literal("Level"),
      description: "",
      type: { choice: ["low", "high"] },
    }
    const type = referenceTo(level)
    const asking: WorkflowDocument = {
      version: 1,
      label: "Ask",
      steps: [
        {
          id: "both",
          kind: "parallel",
          branches: [
            {
              label: "One",
              steps: [
                {
                  id: "ask",
                  kind: "ask",
                  question: "Which?",
                  fields: [{ name: "level", type, label: literal("Level") }],
                },
              ],
            },
          ],
        },
      ],
    }
    const files = [fileOf("inner", asking), fileOf("outer", calling("workflow:inner"))]
    const defsWith = (...choice: ReadonlyArray<string>) =>
      defsOf(files, { ...withoutWorkflows, schemas: [{ ...level, type: { choice } }] })
    const digests = (defs: ReturnType<typeof defsOf>) => defs.map((one) => one.def?.digest)
    const [same, moved] = [defsWith("low", "high"), defsWith("low")]
    expect(same[0]?.entry.document).toEqual(asking)
    expect(JSON.stringify(moved[0]?.entry.document)).toContain(
      JSON.stringify({ choice: ["low"], named: level.name, seen: level.type }),
    )
    expect(digests(moved)[0]).not.toBe(digests(same)[0])
    expect(digests(moved)[1]).not.toBe(digests(same)[1])
    expect(digests(defsWith("low", "high"))).toEqual(digests(same))
  })

  it("gives each workflow its definition: inputs, bindings, outputs, effects, exclusive", () => {
    const document: WorkflowDocument = {
      version: 1,
      label: "Review, then post",
      bindings: [{ kind: MR }],
      steps: [
        { id: "review", kind: "action", action: "agent:review" },
        {
          id: "post",
          kind: "function",
          function: "gitlab.post_review",
          inputs: { comments: "{{ review.findings }}" },
        },
      ],
      outputs: { posted: "{{ post.posted }}", findings: "{{ review.findings }}" },
    }
    const [one] = defsOf([fileOf("review-then-post", document)], withoutWorkflows)
    expect(one?.entry.issues).toEqual([])
    expect(one?.def).toMatchObject({
      name: "review-then-post",
      label: literal("Review, then post"),
      bindings: [{ kind: MR }],
      effects: "external",
      exclusive: true,
      outputs: [
        { name: "posted", type: "number", required: false },
        { name: "findings", type: { list: expect.anything() }, required: false },
      ],
    })
    const shared = defsOf([fileOf("s", { ...document, shared: true })], withoutWorkflows)
    expect(shared[0]?.def?.exclusive).toBeUndefined()
    expect(one?.def?.inMenus).toBeUndefined()
    const hidden = defsOf([fileOf("h", { ...document, inMenus: false })], withoutWorkflows)
    expect(hidden[0]?.def?.inMenus).toBe(false)
  })

  it("lists a file that is not a workflow with why, and never as an action", () => {
    const [bad, named] = defsOf(
      [fileOf("bad", null), fileOf("Bad_Name", calling("agent:review"))],
      withoutWorkflows,
    )
    expect(bad?.def).toBeNull()
    expect(bad?.entry.issues.map((one) => one.code)).toEqual(["workflows.issue.unreadable"])
    expect(named?.def).toBeNull()
    expect(named?.entry.issues.map((one) => one.code)).toEqual(["workflows.issue.fileName"])
  })

  it("changes a workflow's digest when an action it calls changes, through a sub-workflow too", () => {
    const files = [
      fileOf("outer", calling("workflow:inner")),
      fileOf("inner", calling("agent:review")),
    ]
    const before = defsOf(files, fedBack(withoutWorkflows, files))
    const changed: CatalogSnapshot = {
      ...withoutWorkflows,
      launchables: withoutWorkflows.launchables.map(
        (one): Launchable =>
          one.subject.name === "review" ? { ...one, digest: "agent:review#2" } : one,
      ),
    }
    const after = defsOf(files, fedBack(changed, files))
    const digest = (defs: typeof before, name: string) =>
      defs.find((one) => one.entry.name === name)?.def?.digest
    expect(digest(after, "inner")).not.toBe(digest(before, "inner"))
    expect(digest(after, "outer")).not.toBe(digest(before, "outer"))
    // The catalog's own digest of a sub-workflow is never read: it is this digest, fed back.
    expect(defsOf(files, fedBack(changed, files))).toEqual(after)
  })

  it("gives cycle to two workflows that call each other", () => {
    const files = [
      fileOf("ping", calling("workflow:pong")),
      fileOf("pong", calling("workflow:ping")),
    ]
    const snapshot = fedBack(fedBack(withoutWorkflows, files), files)
    expect(codes(files, snapshot)).toEqual({
      ping: ["workflows.issue.cycle"],
      pong: ["workflows.issue.cycle"],
    })
    // A workflow that calls itself is told once.
    const self = [fileOf("loop", calling("workflow:loop"))]
    expect(codes(self, fedBack(withoutWorkflows, self))).toEqual({
      loop: ["workflows.issue.cycle"],
    })
  })

  it.effect("tells two workflows that call each other once settled, and then stays quiet", () =>
    Effect.gen(function* () {
      const files = [
        fileOf("ping", calling("workflow:pong")),
        fileOf("pong", calling("workflow:ping")),
      ]
      // The catalog as the core makes it: each time again from what the definitions said.
      const snapshots: Array<CatalogSnapshot> = [withoutWorkflows]
      for (let round = 0; round < 8; round++) {
        snapshots.push(
          fedBack(
            withoutWorkflows,
            files.map((one) => one),
          ),
        )
        snapshots.push(fedBack(snapshots.at(-1) ?? withoutWorkflows, files))
      }
      const told = yield* Stream.runCollect(
        defsChanges(Stream.make(files), Stream.fromIterable(snapshots)),
      )
      const all = [...told]
      expect(all.length).toBeLessThanOrEqual(3)
      expect(
        all.at(-1)?.map((one) => [one.entry.name, one.entry.issues.map((i) => i.code)]),
      ).toEqual([
        ["ping", ["workflows.issue.cycle"]],
        ["pong", ["workflows.issue.cycle"]],
      ])
    }),
  )
})
