// @vitest-environment happy-dom
import { type Annotation, coreCatalogs, FileAnchor, literal, Refused } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { DaiveClient, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { makeOpenBox, NoteBox, type OpenBox } from "./components/NoteBox.tsx"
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
    for (let round = 0; round < 3; round++) await new Promise((done) => setTimeout(done, 0))
  })

const wait = (ms: number) =>
  act(async () => {
    await new Promise((done) => setTimeout(done, ms))
  })

/**
 * A box on a new note of `src/a.ts`, on a fake server that keeps each `SaveReviewNote`, or refuses
 * it while `refusing` says so.
 */
const mount = async (options: { readonly refusing?: () => boolean } = {}) => {
  const saved: Array<Annotation> = []
  const closed: Array<true> = []
  const client = (tag: string, payload: { readonly note: Annotation }) =>
    tag === "SaveReviewNote"
      ? options.refusing?.() === true
        ? Effect.fail(new Refused({ message: literal("The server is away.") }))
        : Effect.sync(() => {
            saved.push(payload.note)
          })
      : Effect.never
  const box: OpenBox = makeOpenBox()
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  const draw = (open: boolean) =>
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
            {open ? (
              <NoteBox
                session="s1"
                id="note-0001"
                anchor={new FileAnchor({ path: "src/a.ts" })}
                note={box.kept("note-0001") ?? null}
                title="Note · whole file"
                box={box}
                onClose={() => closed.push(true)}
              />
            ) : null}
          </I18nProvider>
        </RegistryProvider>,
      ),
    )
  await draw(true)
  await settle()
  const field = () => {
    const found = container.querySelector<HTMLTextAreaElement>("textarea")
    assert.isNotNull(found)
    return found as HTMLTextAreaElement
  }
  return { container, saved, closed, box, field, draw }
}

/** Types `value` in the textarea `field`, as React reads a change. */
const typeIn = async (field: HTMLTextAreaElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
  await act(async () => {
    setter?.call(field, value)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

const press = (field: HTMLTextAreaElement, key: string, init: KeyboardEventInit = {}) =>
  act(async () => {
    field.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
    )
  })

describe("the box of a note", () => {
  it("saves what I type a moment after I stop, with no Save", async () => {
    const page = await mount()
    await typeIn(page.field(), "Split this file.")
    assert.deepStrictEqual(page.saved, [])
    await wait(500)
    assert.deepStrictEqual(
      page.saved.map((note) => [note.id, note.body]),
      [["note-0001", "Split this file."]],
    )
    assert.strictEqual(page.box.kept("note-0001")?.body, "Split this file.")
    assert.deepStrictEqual(page.closed, [])
  })

  it("keeps what I typed when I press Esc at once, and closes once it is saved", async () => {
    const page = await mount()
    await typeIn(page.field(), "Keep the API.")
    await press(page.field(), "Escape")
    await settle()
    assert.deepStrictEqual(
      page.saved.map((note) => note.body),
      ["Keep the API."],
    )
    assert.strictEqual(page.closed.length, 1)
  })

  it("lets Send wait for what the open box still holds", async () => {
    const page = await mount()
    await typeIn(page.field(), "Rename it.")
    let ok = false
    await act(async () => {
      ok = await page.box.flush()
    })
    assert.isTrue(ok)
    assert.deepStrictEqual(
      page.saved.map((note) => note.body),
      ["Rename it."],
    )
  })

  it("writes what waits when the box goes, and opens again on it", async () => {
    const page = await mount()
    await typeIn(page.field(), "Another file, same rule.")
    await page.draw(false)
    await settle()
    assert.deepStrictEqual(
      page.saved.map((note) => note.body),
      ["Another file, same rule."],
    )
    await page.draw(true)
    await settle()
    assert.strictEqual(page.field().value, "Another file, same rule.")
  })

  it("says Not saved yet when a save fails, and stays open on Esc", async () => {
    let refusing = true
    const page = await mount({ refusing: () => refusing })
    await typeIn(page.field(), "Check the rounding.")
    await press(page.field(), "Escape")
    await settle()
    assert.deepStrictEqual(page.closed, [])
    assert.include(page.container.textContent ?? "", "Not saved yet")
    assert.strictEqual(page.field().value, "Check the rounding.")
    refusing = false
    await press(page.field(), "Enter", { metaKey: true })
    await settle()
    assert.deepStrictEqual(
      page.saved.map((note) => note.body),
      ["Check the rounding."],
    )
    assert.strictEqual(page.closed.length, 1)
  })
})
