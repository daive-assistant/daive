// @vitest-environment happy-dom
import "./renderCounter.ts"
import { coreCatalogs } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { type AppHost, HostContext, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryContext } from "@effect/atom-react"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { MultiplexMessages } from "../src/messages.ts"
import type { TileActions } from "../src/web/components/TileFrame.tsx"
import type { QuietControl } from "../src/web/components/useQuiet.tsx"
import { WallGrid } from "../src/web/components/WallGrid.tsx"
import { WallList } from "../src/web/components/WallList.tsx"
import { NOTHING_OPEN, type Opened } from "../src/web/model/opened.ts"
import { disposeWalls, ids, settle, wallOn } from "./fakeWall.ts"
import { resetRenders, tileRenders } from "./renderCounter.ts"
import { askToRun, sessionOf } from "./sessions.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [
  ...coreCatalogs,
  ...componentsCatalogs,
  ...sdkWebCatalogs,
  MultiplexMessages,
]) {
  catalogs.register(catalog)
}

/** What the core lends a tile, each a mark of its own: what the wall draws, never the core's. */
const host = {
  SessionTile: () => <div data-host="session-tile" />,
  SessionRequest: () => <div data-host="session-request" />,
  SessionGlimpse: () => <div data-host="session-glimpse" />,
  SessionClash: () => null,
  RunTile: () => <div data-host="run-tile" />,
  CloseSessionDialog: () => null,
  registerShortcut: () => () => undefined,
  composer: { insert: () => false, focus: () => false, current: () => null },
} as unknown as AppHost

const ACTIONS: TileActions = {
  open: () => undefined,
  close: () => undefined,
  focus: () => undefined,
  leaveField: () => undefined,
  takeOff: () => undefined,
  swap: () => undefined,
  stop: () => undefined,
  closeSession: () => undefined,
}

const QUIET: QuietControl = { moved: () => undefined, forget: () => undefined, moves: () => [] }

const mounted: Array<{ readonly root: Root; readonly host: HTMLElement }> = []

afterEach(async () => {
  for (const { root, host } of mounted) {
    await act(async () => root.unmount())
    host.remove()
  }
  mounted.length = 0
  disposeWalls()
  resetRenders()
})

/** Mounts the wall `ui` on `wall`'s registry; `draw` draws it again with other props. */
const mount = async (wall: ReturnType<typeof wallOn>, ui: ReactNode) => {
  const element = document.createElement("div")
  document.body.append(element)
  const root = createRoot(element)
  mounted.push({ root, host: element })
  const draw = async (next: ReactNode) => {
    await act(async () => {
      root.render(
        <RegistryContext.Provider value={wall.registry}>
          <I18nProvider language="en" registry={catalogs}>
            <HostContext.Provider value={host}>{next}</HostContext.Provider>
          </I18nProvider>
        </RegistryContext.Provider>,
      )
      await settle()
    })
  }
  await draw(ui)
  return { element, draw }
}

const tilesIn = (element: HTMLElement) =>
  [...element.querySelectorAll<HTMLElement>("[data-tile]")].map((tile) => tile.dataset.tile)

describe("one session that changes on a wall of nine", () => {
  it("redraws its tile alone: the eight others do not render", async () => {
    const sessions = ids(9).map((id) => sessionOf(id))
    const wall = wallOn(sessions)
    const { element } = await mount(
      wall,
      <WallGrid
        seats={sessions.map((session) => `session:${session.id}`)}
        opened={NOTHING_OPEN}
        held={null}
        focusIn={null}
        focused={null}
        frozen={false}
        reading={false}
        actions={ACTIONS}
        quiet={QUIET}
        onFocusTile={() => undefined}
        onSpace={() => undefined}
      />,
    )
    assert.strictEqual(tilesIn(element).length, 9)

    resetRenders()
    await act(async () => {
      await wall.setSessions(
        sessions.map((session, at) =>
          at === 4 ? sessionOf(session.id, { pending: [askToRun("pnpm test")] }) : session,
        ),
      )
    })
    assert.deepStrictEqual([...tileRenders().keys()], ["session:s005"])
  })
})

describe("the list of 200 tiles", () => {
  const SEATS = ids(200).map((id) => `session:${id}`)

  const list = (opened: Opened, focused: string | null) => (
    <WallList
      seats={SEATS}
      opened={opened}
      held={null}
      focusIn={null}
      focused={focused}
      frozen={false}
      actions={ACTIONS}
      quiet={QUIET}
      onFocusTile={() => undefined}
      onSpace={() => undefined}
    />
  )

  const onList = () => wallOn(ids(200).map((id) => sessionOf(id)))

  it("mounts only the rows near its box, and follows the scroll", async () => {
    const { element } = await mount(onList(), list(NOTHING_OPEN, null))
    const grid = element.querySelector<HTMLElement>("[role=grid]")
    assert.isNotNull(grid)
    if (grid === null) return
    assert.strictEqual(grid.getAttribute("aria-rowcount"), "200")
    // 790 px of box and 200 px of margin below it, rows of 56 px and their gutter.
    const first = tilesIn(element)
    assert.isAtLeast(first.length, 15)
    assert.isAtMost(first.length, 26)
    assert.include(first, "session:s001")
    assert.notInclude(first, "session:s200")

    await act(async () => {
      grid.scrollTop = 199 * 60 - 790
      grid.dispatchEvent(new Event("scroll"))
      await settle()
    })
    const last = tilesIn(element)
    assert.include(last, "session:s200")
    // The first row stays, as the tab stop of the grid; nothing else from the top.
    assert.include(last, "session:s001")
    assert.notInclude(last, "session:s002")
    assert.isAtMost(last.length, 26)
  })

  it("keeps the focused and the open rows mounted, wherever the list is", async () => {
    const { element, draw } = await mount(
      onList(),
      list({ hand: "session:s003", glance: null }, null),
    )
    const grid = element.querySelector<HTMLElement>("[role=grid]")
    if (grid === null) return assert.fail("no grid")
    await act(async () => {
      grid.scrollTop = 150 * 60
      grid.dispatchEvent(new Event("scroll"))
      await settle()
    })
    await draw(list({ hand: "session:s003", glance: null }, "session:s120"))
    const now = tilesIn(element)
    assert.include(now, "session:s003")
    assert.include(now, "session:s120")
    assert.isAtMost(now.length, 26)
  })
})
