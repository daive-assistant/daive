import { assert, describe, it } from "@effect/vitest"
import {
  AUTHOR_INSTRUCTIONS,
  AUTHOR_TOOLS,
  DOCUMENT_REFERENCE,
  WRITING_TOOLS,
  writingInstructions,
} from "../src/server/application/Author.ts"

const instructions = [
  AUTHOR_INSTRUCTIONS,
  writingInstructions({ draft: "abc123" }),
  writingInstructions({ agent: "fix-ci" }),
]

/** The tools a text tells the model to call: `<plugin>_<name>`, as the model sees them. */
const calledIn = (text: string) => [...new Set(text.match(/\b[a-z]+_[a-z_]+_agents?\b/g) ?? [])]

describe("the Author", () => {
  it("proposes through its tools, or writes its file and checks it, and reads my agents either way", () => {
    assert.deepStrictEqual([...AUTHOR_TOOLS], ["list_agents", "read_agent", "propose_agent"])
    assert.deepStrictEqual([...WRITING_TOOLS], ["list_agents", "read_agent", "check_agent"])
  })

  it("is told to call its own tools by the names the model sees, and no other", () => {
    assert.deepStrictEqual(calledIn(AUTHOR_INSTRUCTIONS).toSorted(), [
      "agents_list_agents",
      "agents_propose_agent",
      "agents_read_agent",
    ])
    for (const text of instructions.slice(1)) {
      assert.deepStrictEqual(calledIn(text).toSorted(), [
        "agents_check_agent",
        "agents_list_agents",
        "agents_read_agent",
      ])
    }
  })

  it("gets what it needs of Daive in its instructions, not from the core's docs", () => {
    for (const text of instructions) {
      assert.notInclude(text, "core_")
      assert.include(text, DOCUMENT_REFERENCE)
    }
  })

  it("is told the document of version 1, without what an agent no longer holds", () => {
    assert.include(DOCUMENT_REFERENCE, "The document (version 1)")
    assert.include(DOCUMENT_REFERENCE, '{ "version": 1, "name": "fix-ci"')
    for (const gone of ["reactions", "prepare", "extensions", "presenter", '"view"']) {
      assert.notInclude(DOCUMENT_REFERENCE, gone)
    }
  })

  it("names the file it writes: a draft's agent.json, or the agent's own", () => {
    assert.include(writingInstructions({ draft: "abc123" }), "`agent.json`")
    assert.include(writingInstructions({ agent: "fix-ci" }), "`fix-ci.json`")
  })
})
