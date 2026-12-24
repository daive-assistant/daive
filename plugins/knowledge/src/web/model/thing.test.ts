import { literal } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import type { Ontology, Proof, Relation, Thing, ThingPage, ThingRow } from "../../shared/index.ts"
import {
  contradictionsOf,
  draftOf,
  groupsOf,
  inputsOf,
  interleaved,
  isSame,
  kindsOf,
  linkChoicesOf,
  mineOf,
  sentOf,
  straysOf,
} from "./thing.ts"

const ONTOLOGY: Ontology = {
  version: 1,
  base: "team-7f3a",
  types: [
    { name: "Service", description: "Something we run." },
    {
      name: "Pitfall",
      description: "What bites.",
      fields: [
        {
          name: "symptom",
          type: "string",
          label: literal("Symptom"),
          description: "What one sees.",
        },
      ],
    },
    { name: "Issue", description: "Work to do.", from: ["linear.issue"] },
  ],
  relations: [
    { name: "AFFECTS", description: "It shows there.", from: ["Pitfall"], to: ["Service"] },
    { name: "FOUND_IN", description: "Learned there.", from: ["Pitfall"], to: ["Issue"] },
  ],
}
const PROOF: Proof = {
  by: "me",
  at: 1,
  batch: "b1",
  session: null,
  source: null,
  quote: null,
  trust: "own",
}
const row = (id: string, type: string, title: string): ThingRow => ({
  id,
  type,
  title,
  label: null,
  summary: null,
  proof: PROOF,
  issues: [],
})
const PITFALL: Thing = {
  ...row("t-1", "Pitfall", "Retries double the invoice"),
  text: "Use one key.",
  fields: { symptom: "Billed twice." },
  target: null,
}
const ISSUE = row("linear.issue:7", "Issue", "Webhooks retry twice")
const relation = (id: string, name: string, from: string, to: string): Relation => ({
  id,
  name,
  from,
  to,
  proof: PROOF,
  issues: [],
})
const PAGE: ThingPage = {
  thing: PITFALL,
  around: {
    things: [
      PITFALL,
      row("t-2", "Pitfall", "Retries are safe"),
      row("s-1", "Service", "billing"),
      ISSUE,
    ],
    relations: [
      relation("r-2", "FOUND_IN", "t-1", ISSUE.id),
      relation("r-1", "AFFECTS", "t-1", "s-1"),
      relation("r-3", "CONTRADICTS", "t-2", "t-1"),
    ],
    cut: false,
  },
  contradicts: ["t-2"],
}

describe("the form of a thing", () => {
  it("is drawn from the fields of its type", () => {
    const pitfall = ONTOLOGY.types.find((one) => one.name === "Pitfall")
    expect(inputsOf(pitfall)).toEqual([
      {
        name: "symptom",
        type: "string",
        label: literal("Symptom"),
        help: literal("What one sees."),
      },
    ])
    expect(inputsOf(undefined)).toEqual([])
    expect(mineOf(ONTOLOGY).map((one) => one.name)).toEqual(["Service", "Pitfall"])
  })

  it("sends what its type has, and nothing empty", () => {
    const draft = {
      type: "Pitfall",
      title: "  Billed twice ",
      text: "  ",
      fields: { symptom: "", old: "kept?" },
    }
    const pitfall = ONTOLOGY.types.find((one) => one.name === "Pitfall")
    expect(straysOf(pitfall, draft.fields)).toEqual(["old"])
    expect(sentOf(ONTOLOGY, draft)).toEqual({
      type: "Pitfall",
      title: "Billed twice",
      text: null,
      fields: {},
    })
    expect(isSame(draftOf(PITFALL), { ...draftOf(PITFALL), text: PITFALL.text })).toBe(true)
    expect(isSame(draftOf(PITFALL), draft)).toBe(false)
  })
})

describe("the relations of a thing", () => {
  it("are grouped by name and by way, what it contradicts apart", () => {
    expect(
      groupsOf(PAGE).map(({ name, direction, items }) => [name, direction, items.length]),
    ).toEqual([
      ["AFFECTS", "out", 1],
      ["FOUND_IN", "out", 1],
    ])
    expect(contradictionsOf(PAGE)).toMatchObject([
      { id: "t-2", other: { title: "Retries are safe" }, relation: { id: "r-3" } },
    ])
  })

  it("read the other way from the other end", () => {
    const [group] = groupsOf({ ...PAGE, thing: { ...PITFALL, id: ISSUE.id } })
    expect(group).toMatchObject({ name: "FOUND_IN", direction: "in" })
  })

  it("offer only what the ontology lets", () => {
    expect(linkChoicesOf(ONTOLOGY, "Service").map((one) => one.key)).toEqual([
      "in:AFFECTS",
      "out:CONTRADICTS",
    ])
    expect(kindsOf(ONTOLOGY, ["Issue", "Service"])).toEqual(new Map([["linear.issue", "Issue"]]))
  })
})

describe("what a relation may go to", () => {
  it("shows the first of each type before the second of any", () => {
    expect(interleaved([["a1", "a2", "a3"], [], ["b1"]])).toEqual(["a1", "b1", "a2", "a3"])
    expect(interleaved([])).toEqual([])
  })
})
