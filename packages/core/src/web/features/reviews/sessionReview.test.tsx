// @vitest-environment happy-dom
import {
  Annotation,
  coreCatalogs,
  FileAnchor,
  LinesAnchor,
  type SessionReview as Review,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import {
  type AppHost,
  DaiveClient,
  HostContext,
  type ShortcutSpec,
  sdkWebCatalogs,
} from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { WorkspacesWebMessages } from "../workspaces/index.ts"
import { SessionReview } from "./components/SessionReview.tsx"
import { ReviewsWebMessages } from "./messages.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [
  ...coreCatalogs,
  ...componentsCatalogs,
  ...sdkWebCatalogs,
  ReviewsWebMessages,
  WorkspacesWebMessages,
]) {
  catalogs.register(catalog)
}

const roots = new Set<Root>()
afterEach(async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
})

const settle = () =>
  act(async () => {
    for (let round = 0; round < 5; round++) await new Promise((done) => setTimeout(done, 0))
  })

const patchOf = (lines: number) =>
  [
    `@@ -0,0 +1,${lines} @@`,
    ...Array.from({ length: lines }, (_, index) => `+line ${index + 1}`),
  ].join("\n")

const file = (path: string) => ({
  path,
  status: " M",
  additions: 3,
  deletions: 0,
  patch: patchOf(3),
  truncated: false,
})

const noteOn = (id: string, path: string, line: number | null) => ({
  note: new Annotation({
    id,
    anchor:
      line === null
        ? new FileAnchor({ path })
        : new LinesAnchor({
            path,
            side: "new",
            start: line,
            end: line,
            quote: [`line ${line}`],
            before: [],
            after: [],
          }),
    body: `About ${path}.`,
    suggestion: null,
    createdAt: 1,
    updatedAt: 1,
  }),
  place:
    line === null
      ? ({ _tag: "Here", start: 0, end: 0, near: false } as const)
      : ({ _tag: "Here", start: line, end: line, near: false } as const),
})

/** Two files, a note on the second's line 2 and one on the whole first. */
const REVIEW: Review = {
  base: { used: "start", at: 1, rewritten: false },
  tree: null,
  skipped: 0,
  diff: { files: [file("src/a.ts"), file("src/b.ts")], truncated: false },
  draft: {
    notes: [noteOn("note-b-0002", "src/b.ts", 2), noteOn("note-a-file", "src/a.ts", null)],
    summary: "",
  },
  rounds: [],
}

/** The Changes tab of `s1` on a fake server that reads `REVIEW`, its shortcuts kept by id. */
const mount = async () => {
  let reads = 0
  const client = (tag: string) =>
    tag === "ReadSessionReview"
      ? Effect.sync(() => {
          reads += 1
          return REVIEW
        })
      : Effect.never
  const shortcuts = new Map<string, ShortcutSpec>()
  const host = {
    registerShortcut: (spec: ShortcutSpec) => {
      shortcuts.set(spec.id, spec)
      return () => {
        if (shortcuts.get(spec.id) === spec) shortcuts.delete(spec.id)
      }
    },
    toast: () => undefined,
    composer: { insert: () => false, focus: () => false, current: () => null },
  } as unknown as AppHost
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  const draw = (turnEnd: number) =>
    act(async () =>
      root.render(
        <RegistryProvider
          initialValues={
            [
              [
                DaiveClient.runtime.layer,
                Layer.succeed(DaiveClient, client as unknown as DaiveClient["Service"]),
              ],
            ] as never
          }
        >
          <I18nProvider language="en" registry={catalogs}>
            <HostContext value={host}>
              <SessionReview session="s1" working={false} turnEnd={turnEnd} others={0} />
            </HostContext>
          </I18nProvider>
        </RegistryProvider>,
      ),
    )
  await draw(0)
  await settle()
  const run = async (id: string) => {
    const spec = shortcuts.get(id)
    assert.isDefined(spec, id)
    await act(async () => spec?.run())
    await settle()
  }
  const button = (name: string) =>
    [...container.querySelectorAll("button")].find((one) => one.textContent?.trim() === name) ??
    null
  return { container, draw, run, button, reads: () => reads }
}

describe("the Changes tab of a session", () => {
  it("reloads nothing when a turn ends while I write, and says the code moved", async () => {
    const page = await mount()
    const before = page.reads()
    await act(async () => page.button("Comment on file")?.click())
    await settle()
    assert.isNotNull(page.container.querySelector("textarea[aria-label='Note · whole file']"))

    await page.draw(1)
    await settle()
    assert.strictEqual(page.reads(), before)
    assert.include(page.container.textContent ?? "", "The code moved while you were writing.")
    // The box stays open.
    assert.isNotNull(page.container.querySelector("textarea[aria-label='Note · whole file']"))

    const banner = [...page.container.querySelectorAll("[role]")].find((one) =>
      one.textContent?.includes("The code moved while you were writing."),
    )
    const refresh = [...(banner?.querySelectorAll("button") ?? [])].find(
      (one) => one.textContent?.trim() === "Refresh",
    )
    assert.isDefined(refresh)
    await act(async () => refresh?.click())
    await settle()
    assert.strictEqual(page.reads(), before + 1)
    assert.notInclude(page.container.textContent ?? "", "The code moved while you were writing.")
  })

  it("goes from note to note across the files with n and p, in the order of the files", async () => {
    const page = await mount()
    const focused = () =>
      (document.activeElement as HTMLElement | null)?.getAttribute("data-review-note") ?? null
    await page.run("reviews.nextNote")
    assert.strictEqual(focused(), "note-a-file")
    await page.run("reviews.nextNote")
    assert.strictEqual(focused(), "note-b-0002")
    await page.run("reviews.previousNote")
    assert.strictEqual(focused(), "note-a-file")
  })
})
