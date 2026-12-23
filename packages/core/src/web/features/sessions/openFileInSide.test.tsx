// @vitest-environment happy-dom
import type { SideOpen } from "@daive/sdk/web"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { Code } from "lucide-react"
import { act } from "react"
import { OpenFileInSide, SessionSideContext } from "./components/session/SessionSides.tsx"
import { cleanup, makeFakeDaive, mountOn } from "./redrawsHarness.tsx"

const mount = async (tool: string, input: unknown) => {
  const opened: Array<[string, SideOpen]> = []
  const api = {
    sides: [
      {
        plugin: "probe",
        value: {
          id: "probe",
          title: { literal: "Probe" },
          icon: Code,
          openLabel: { literal: "Open the probe" },
          closeLabel: { literal: "Close the probe" },
          openFileLabel: { literal: "Open in the probe" },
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
      <OpenFileInSide tool={tool} input={input} toolUse="toolu_9" />
    </SessionSideContext>,
  )
  return { mounted, opened }
}

const click = (container: HTMLElement) =>
  act(async () =>
    container.querySelector<HTMLElement>('[data-testid="open-file-in-probe"]')?.click(),
  )

afterEach(cleanup)

describe("the open icon of a card", () => {
  it("hands an edit's side what the edit wrote, to find its line", async () => {
    const { mounted, opened } = await mount("Edit", {
      file_path: "/w/a.ts",
      old_string: "a\nb",
      new_string: "a\nB\nc",
    })
    await click(mounted.container)
    assert.deepStrictEqual(opened, [
      ["probe", { path: "/w/a.ts", toolUse: "toolu_9", find: { text: "a\nB\nc", offset: 1 } }],
    ])
  })

  it("hands a read's side the file alone", async () => {
    const { mounted, opened } = await mount("Read", { file_path: "/w/a.ts" })
    await click(mounted.container)
    assert.deepStrictEqual(opened, [["probe", { path: "/w/a.ts", toolUse: "toolu_9" }]])
  })
})
