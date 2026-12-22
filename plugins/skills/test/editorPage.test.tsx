// @vitest-environment happy-dom
import { coreCatalogs } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { type AppHost, DaiveClient, HostContext, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { afterEach, describe, expect, it } from "@effect/vitest"
import { Effect, Layer, Stream } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { SkillsMessages } from "../src/messages.ts"
import { MINE, NO_FIELDS } from "../src/shared/index.ts"
import { SkillsClient } from "../src/web/data/atoms.ts"
import { MineSkillPage } from "../src/web/pages/SkillEditorPage.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs, SkillsMessages]) {
  catalogs.register(catalog)
}

/** What the core lends the page: nothing of it is what these tests look at. */
const host = {
  SessionConversation: () => <div data-host="conversation" />,
  registerShortcut: () => () => undefined,
  toast: () => undefined,
  composer: { insert: () => false, focus: () => false, current: () => null },
} as unknown as AppHost

const roots = new Set<Root>()

const close = async () => {
  for (const root of roots) await act(async () => root.unmount())
  roots.clear()
  document.body.innerHTML = ""
}

afterEach(async () => {
  await close()
  sessionStorage.clear()
})

const settle = () =>
  act(async () => {
    for (let round = 0; round < 5; round++) await new Promise((done) => setTimeout(done, 5))
  })

const all = <E extends HTMLElement>(selector: string) => [...document.querySelectorAll<E>(selector)]
/** The step on screen, the only one. */
const shown = () => {
  const [step, ...others] = all("[data-wizard-step]:not([hidden])")
  if (step === undefined || others.length > 0) throw new Error("not one step")
  return step
}
/** Goes to the step `name` by the list of steps, as I do. */
const goTo = async (name: string) => {
  const step = all('nav[aria-label="Steps"] button').find((one) => one.textContent?.includes(name))
  if (step === undefined) throw new Error(`no step ${name}`)
  await act(async () => step.click())
  await settle()
}
const press = async (name: string, within: ParentNode = document) => {
  const button = [...within.querySelectorAll<HTMLElement>("button, [role=radio]")].find(
    (one) => one.textContent?.trim().startsWith(name) || one.getAttribute("aria-label") === name,
  )
  if (button === undefined) throw new Error(`no button ${name}`)
  await act(async () => button.click())
  await settle()
}
const type = async (field: HTMLInputElement | HTMLTextAreaElement | null, text: string) => {
  if (field === null) throw new Error("no field")
  const proto = Object.getPrototypeOf(field)
  await act(async () => {
    field.focus()
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(field, text)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

const file = (path: string) => ({ path, kind: "file", size: 10, linkTarget: null })

const DETAIL = {
  summary: {
    place: MINE,
    placeName: null,
    folder: "standup",
    synced: false,
    command: "standup",
    description: "Says what I did.",
    whenToUse: null,
    argumentHint: null,
    arguments: [],
    invocation: "both",
    model: null,
    effort: null,
    context: null,
    agent: null,
    allowedTools: [],
    path: "~/.claude/skills/standup",
    linkTarget: null,
    digest: "d1",
    updatedAt: 1,
    fileCount: 3,
    files: ["SKILL.md", "notes.md", "more.md"],
    issues: [],
    blocked: false,
    writable: true,
  },
  text: "---\nname: standup\ndescription: Says what I did.\n---\nDo it.\n",
  state: "valid",
  yamlError: null,
  fields: { ...NO_FIELDS, name: "standup", description: "Says what I did." },
  unknown: [],
  body: "Do it.\n",
  files: [file("SKILL.md"), file("notes.md"), file("more.md")],
  moreFiles: 0,
  digest: "d1",
}

/** The editor of a skill of mine; the files it was asked to write. */
const open = async () => {
  const written: Array<unknown> = []
  const plugin = (tag: string, payload: { readonly path: string }) => {
    switch (tag) {
      case "ListSkill":
        return Effect.succeed(DETAIL)
      case "ListSkillFile":
        return Effect.succeed({ _tag: "Text", text: `${payload.path} as saved`, digest: "f1" })
      case "SaveSkillFile":
        written.push(payload)
        return Effect.succeed({ digest: "f2" })
      default:
        return tag.startsWith("Watch") ? Stream.never : Effect.never
    }
  }
  const core = (tag: string) => (tag.startsWith("Watch") ? Stream.never : Effect.never)
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider
        initialValues={[
          [DaiveClient.runtime.layer as never, Layer.succeed(DaiveClient, core as never)],
          [SkillsClient.runtime.layer as never, Layer.succeed(SkillsClient, plugin as never)],
        ]}
      >
        <I18nProvider language="en" registry={catalogs}>
          <HostContext.Provider value={host}>
            <MineSkillPage params={{ "*": "standup" }} />
          </HostContext.Provider>
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return { written }
}

const editorOf = (path: string) =>
  shown().querySelector<HTMLTextAreaElement>(`textarea[aria-label="${path}"]`)
/** Whether closing the tab now would be stopped by the browser's question. */
const warned = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }))

describe("a supporting file of a skill, step by step", () => {
  it("keeps what I typed in it as I look at another step, and warns before it is lost", async () => {
    const { written } = await open()
    await goTo("Instructions")
    await press("notes.md", shown())
    expect(warned()).toBe(false)
    await type(editorOf("notes.md"), "mine")
    expect(warned()).toBe(true)

    await goTo("Identity")
    expect(warned()).toBe(true)
    await goTo("Instructions")
    expect(editorOf("notes.md")?.value).toBe("mine")

    // Another file never takes its place.
    await press("more.md", shown())
    expect(shown().textContent).toContain("I save or close notes.md first")
    expect(editorOf("notes.md")?.value).toBe("mine")

    await press("Save notes.md", shown())
    expect(written).toMatchObject([{ path: "notes.md", text: "mine", base: "f1" }])
    expect(warned()).toBe(false)
    await press("more.md", shown())
    expect(editorOf("more.md")?.value).toBe("more.md as saved")
  })
})
