import { assert, describe, it } from "@effect/vitest"
import { bodyTextOf, noteTextOf } from "../../../src/server/runs/domain/logLines.ts"

describe("Daive's own lines in a run's log", () => {
  it("escapes each printed line that would read as one of them, and nothing else", () => {
    assert.strictEqual(
      bodyTextOf("[daive] write forge.post on team/api!42: confirmed\n", true),
      "\\[daive] write forge.post on team/api!42: confirmed\n",
    )
    assert.strictEqual(
      bodyTextOf("ok\n  [daive] write x\r\n\r[daive] y\nsaid [daive] here\n", true),
      "ok\n\\  [daive] write x\r\n\\\r[daive] y\nsaid [daive] here\n",
    )
    // The end of a line the log had not finished is no start of one.
    assert.strictEqual(bodyTextOf("[daive] z\n", false), "[daive] z\n")
    assert.strictEqual(bodyTextOf("[daivex] z\n[Daive] w\n", true), "[daivex] z\n[Daive] w\n")
  })

  it("starts one on a line of its own, ended once", () => {
    assert.strictEqual(noteTextOf("write a.b: confirmed\n", true), "[daive] write a.b: confirmed\n")
    assert.strictEqual(
      noteTextOf("write a.b: confirmed", false),
      "\n[daive] write a.b: confirmed\n",
    )
  })
})
