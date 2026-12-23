// @vitest-environment happy-dom
import type { Receipt } from "@daive/sdk/contracts"
import type { SideOpen } from "@daive/sdk/web"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { Code } from "lucide-react"
import { act } from "react"
import { ReceiptPanel } from "./components/conversation/ReceiptPanel.tsx"
import { SessionSideContext } from "./components/session/SessionSides.tsx"
import { cleanup, makeFakeDaive, mountOn } from "./redrawsHarness.tsx"

const receipt: Receipt = {
  files: [{ path: "src/webhooks.ts", outside: false, inert: false, edits: 2, seq: 3, at: 1_000 }],
  filesMore: 0,
  commands: [
    {
      command: "pnpm test",
      by: "claude",
      checks: ["test"],
      outcome: "passed",
      unclear: null,
      exitCode: 0,
      seq: 5,
      at: 2_000,
      rerun: null,
    },
  ],
  commandsMore: 0,
  ran: 1,
  failed: 0,
  signal: "fresh",
  check: null,
  weakerSince: false,
  editedAfter: [],
  editedAfterCount: 0,
  subagentAfter: false,
  costUsd: null,
  durationMs: null,
}

const mount = async () => {
  const opened: Array<[string, SideOpen]> = []
  const api = {
    sides: [
      {
        plugin: "editor",
        value: {
          id: "editor",
          title: { literal: "Editor" },
          icon: Code,
          openLabel: { literal: "Open the editor" },
          closeLabel: { literal: "Close the editor" },
          openFileLabel: { literal: "Open in the editor" },
          component: () => null,
        },
      },
    ],
    open: null,
    show: () => null,
    openFile: (side: string, open: SideOpen) => {
      opened.push([side, open])
    },
  }
  const mounted = await mountOn(
    makeFakeDaive(),
    <SessionSideContext value={api}>
      <ReceiptPanel receipt={receipt} look={null} tinted onShow={() => undefined} focus={false} />
    </SessionSideContext>,
  )
  return { mounted, opened }
}

const press = (element: Element | null, key: string) =>
  act(async () => {
    assert.isNotNull(element)
    ;(element as HTMLElement).focus()
    element?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
  })

afterEach(cleanup)

describe("the receipt's panel", () => {
  it("opens a file's row beside the conversation by o, not a command's", async () => {
    const { mounted, opened } = await mount()
    let page = 0
    const count = () => {
      page++
    }
    window.addEventListener("keydown", count)
    try {
      await press(mounted.container.querySelector("[data-receipt-file]"), "o")
      assert.deepStrictEqual(opened, [["editor", { path: "src/webhooks.ts" }]])
      // The page's own `o` is not also run.
      assert.strictEqual(page, 0)
      const rows = mounted.container.querySelectorAll("[data-receipt-row]")
      await press(rows[rows.length - 1] ?? null, "o")
      assert.strictEqual(opened.length, 1)
    } finally {
      window.removeEventListener("keydown", count)
    }
  })

  it("opens it by its ↗ too", async () => {
    const { mounted, opened } = await mount()
    const arrow = mounted.container.querySelector<HTMLElement>('[data-testid="receipt-open-file"]')
    assert.include(arrow?.textContent ?? "", "Open in the editor · webhooks.ts")
    await act(async () => arrow?.click())
    assert.deepStrictEqual(opened, [["editor", { path: "src/webhooks.ts" }]])
  })
})
