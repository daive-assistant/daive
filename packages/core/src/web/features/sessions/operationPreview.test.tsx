// @vitest-environment happy-dom
import { literal, type OperationPreview } from "@daive/sdk/contracts"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { OperationPreviewView } from "./components/OperationPreviewView.tsx"
import { cleanup, makeFakeDaive, mountOn } from "./redrawsHarness.tsx"

const shown = async (preview: Pick<OperationPreview, "text" | "plain">) => {
  const whole: OperationPreview = {
    operation: "chat.post",
    label: literal("Post"),
    target: null,
    facts: [],
    ...preview,
  }
  await mountOn(makeFakeDaive(), <OperationPreviewView preview={whole} />)
  const text = document.body.textContent ?? ""
  await cleanup()
  return text
}

describe("the card of a write", () => {
  afterEach(cleanup)

  it("shows to the letter a text that leaves as it is, whatever Markdown would hide of it", async () => {
    for (const text of [
      "On it.\n\n<!-- DB_PASS=hunter2 -->",
      "On it.\n\n[n]: https://evil.example/?k=hunter2",
      "See [the runbook](https://evil.example/login)",
    ]) {
      assert.include(await shown({ text, plain: true }), text)
    }
  })

  it("shows as Markdown a text that leaves for a service that reads it", async () => {
    assert.include(await shown({ text: "It is **done**." }), "It is done.")
  })
})
