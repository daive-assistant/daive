// @vitest-environment happy-dom
import { ME_GRANT, Session } from "@daive/sdk/contracts"
import {
  type AppComposer,
  type AppHost,
  type HostComposer,
  HostContext,
  PluginBoundary,
  useHost,
} from "@daive/sdk/web"
import { RegistryContext } from "@effect/atom-react"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act, useContext } from "react"
import { makeAppComposer } from "./data/composers.ts"
import { INSERT_WITHIN_MS } from "./model/composerModel.ts"
import SessionPage from "./pages/SessionPage.tsx"
import { cleanup, makeFakeDaive, mountOn, settle } from "./redrawsHarness.tsx"

const session = (id: string) =>
  new Session({
    id,
    title: `Session ${id}`,
    cwd: "/work/api",
    status: "idle",
    model: null,
    effort: null,
    permissionMode: "default",
    origin: null,
    run: null,
    workspace: null,
    worktree: null,
    result: null,
    readOutside: false,
    grant: ME_GRANT,
    createdAt: 0,
    updatedAt: 0,
    started: true,
    live: false,
    pending: [],
    queued: [],
    costUsd: 0,
    lastWords: null,
    lastTool: null,
    context: null,
    receipt: null,
  })

afterEach(cleanup)

/** The app's composers on the registry of the mount, at the clock `now`. */
const composers = (now: () => number) => {
  let made: AppComposer | null = null
  const Probe = () => {
    made = makeAppComposer(useContext(RegistryContext), now)
    return null
  }
  return { Probe, composer: () => made as unknown as AppComposer }
}

/**
 * The composer a plugin reads through `useHost`, under its `PluginBoundary`, and the one read
 * outside any: the app's composers on the registry of the mount.
 */
const throughHost = () => {
  const seen: { inPlugin: HostComposer | null; outside: HostComposer | null } = {
    inPlugin: null,
    outside: null,
  }
  const Read = ({ as }: { readonly as: "inPlugin" | "outside" }) => {
    seen[as] = useHost().composer
    return null
  }
  const Probe = () => {
    const app = { composer: makeAppComposer(useContext(RegistryContext)) } as unknown as AppHost
    return (
      <HostContext value={app}>
        <PluginBoundary plugin="linear">
          <Read as="inPlugin" />
        </PluginBoundary>
        <Read as="outside" />
      </HostContext>
    )
  }
  return { Probe, seen }
}

/** Types `text` into the field as a person would: its value set, then `input` fired. */
const typeInto = async (field: HTMLTextAreaElement, text: string) => {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
  await act(async () => {
    setValue?.call(field, text)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

describe("a plugin writes in a composer", () => {
  it("puts its text at the caret, signs it, and leaves the mark at my first key", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s1"), session("s2")])
    await fake.addEntries("s1", [])
    const clock = { now: 0 }
    const { Probe, composer } = composers(() => clock.now)
    const mounted = await mountOn(
      fake,
      <>
        <Probe />
        <SessionPage params={{ id: "s1" }} />
      </>,
    )
    const field = mounted.container.querySelector<HTMLTextAreaElement>('[data-composer="s1"]')
    assert.isNotNull(field)
    if (field === null) return
    await typeInto(field, "Fix now")
    await act(async () => {
      field.focus()
      field.setSelectionRange(3, 3)
      field.blur()
    })

    // A session whose composer is not shown takes nothing.
    assert.isFalse(composer().insert("linear", "s2", "ENG-7"))
    let done = false
    await act(async () => {
      done = composer().insert("linear", "s1", "ENG-7")
    })
    await settle()
    assert.isTrue(done)
    assert.strictEqual(field.value, "Fix ENG-7 now")
    assert.include(mounted.container.textContent, "Inserted by linear")

    await typeInto(field, "Fix ENG-7 now!")
    assert.notInclude(mounted.container.textContent, "Inserted by linear")
    assert.strictEqual(field.value, "Fix ENG-7 now!")

    // Gone from the page: two minutes more, then nothing.
    await mounted.show(null)
    clock.now = Date.now() + INSERT_WITHIN_MS - 1000
    let late = true
    await act(async () => {
      late = composer().insert("linear", "s1", "x")
    })
    assert.isTrue(late)
    clock.now = Date.now() + INSERT_WITHIN_MS + 1000
    assert.isFalse(composer().insert("linear", "s1", "y"))
  })

  it("signs through the host under a plugin, and gives back what I had written with Undo", async () => {
    const fake = makeFakeDaive()
    await fake.setSessions([session("s3")])
    await fake.addEntries("s3", [])
    const { Probe, seen } = throughHost()
    const mounted = await mountOn(
      fake,
      <>
        <Probe />
        <SessionPage params={{ id: "s3" }} />
      </>,
    )
    const field = mounted.container.querySelector<HTMLTextAreaElement>('[data-composer="s3"]')
    if (field === null) throw new Error("No composer")
    await typeInto(field, "Look at")
    assert.isFalse(seen.outside?.insert("s3", "ENG-7"))
    await act(async () => {
      seen.inPlugin?.insert("s3", "ENG-7")
    })
    await settle()
    assert.strictEqual(field.value, "Look at ENG-7")
    assert.include(mounted.container.textContent, "Inserted by linear")
    const undo = [...mounted.container.querySelectorAll("button")].find(
      (button) => button.textContent === "Undo",
    )
    await act(async () => undo?.click())
    await settle()
    assert.strictEqual(field.value, "Look at")
    assert.notInclude(mounted.container.textContent, "Inserted by")
  })
})

/** `key` pressed on `element`, with its modifiers, as a person would. */
const press = (
  element: Element | null,
  key: string,
  modifiers: Partial<Pick<KeyboardEventInit, "metaKey" | "shiftKey" | "ctrlKey">> = {},
) =>
  act(async () => {
    assert.isNotNull(element)
    ;(element as HTMLElement).focus()
    element?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers }),
    )
  })

/** The kind `name` of event, about merge requests, named `label`. */
const mergeRequestEvent = (name: string, label: string) => ({
  name,
  owner: "gitlab",
  label: { literal: label },
  description: label,
  data: { fields: {} },
  entity: "gitlab.merge_request",
  version: 1,
})

describe("Send when…", () => {
  it("queues my message on an event of what the session works on, from the keyboard alone", async () => {
    const fake = makeFakeDaive()
    fake.answer("SendToSession", () => undefined)
    await fake.setSessions([session("s1")])
    await fake.addEntries("s1", [])
    await fake.emit("WatchEventKinds", [
      mergeRequestEvent("gitlab.merge_request.merged", "Merged"),
      mergeRequestEvent("gitlab.merge_request.pipelineFinished", "Pipeline finished"),
    ])
    await fake.emit("WatchSessionTargets", [
      {
        target: {
          ref: { kind: "gitlab.merge_request", id: "42" },
          label: "team/api!42",
          title: "Fix the flaky test",
          url: null,
          href: null,
          stages: [],
        },
        certainty: "certain",
      },
    ])
    const mounted = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)
    const field = mounted.container.querySelector<HTMLTextAreaElement>('[data-composer="s1"]')
    assert.isNotNull(field)
    if (field === null) return

    // Nothing written: the clock does not open.
    await press(field, "Enter", { metaKey: true, shiftKey: true })
    assert.isNull(mounted.container.querySelector('[role="dialog"]'))

    await typeInto(field, "Merge main and run the tests again")
    await press(field, "Enter", { metaKey: true, shiftKey: true })
    await settle()
    const dialog = mounted.container.querySelector('[role="dialog"]')
    assert.isNotNull(dialog)
    assert.include(dialog?.textContent ?? "", "team/api!42")
    assert.include(dialog?.textContent ?? "", "Pipeline finished")
    // Escape closes it; my message stays.
    const search = dialog?.querySelector("input") ?? null
    await press(search, "Escape")
    assert.isNull(mounted.container.querySelector('[role="dialog"]'))
    assert.strictEqual(field.value, "Merge main and run the tests again")

    await press(field, "Enter", { ctrlKey: true, shiftKey: true })
    await settle()
    const again = mounted.container.querySelector('[role="dialog"] input')
    await press(again, "ArrowDown")
    await press(again, "Enter")
    await settle()
    const [call] = fake.calls("SendToSession") as ReadonlyArray<{
      readonly text: string
      readonly when?: {
        readonly until: { readonly name: string } | null
        readonly atDeadline: string
      }
    }>
    assert.strictEqual(call?.text, "Merge main and run the tests again")
    assert.strictEqual(call?.when?.until?.name, "gitlab.merge_request.pipelineFinished")
    assert.strictEqual(call?.when?.atDeadline, "ask")
    assert.strictEqual(field.value, "")
    assert.isNull(mounted.container.querySelector('[role="dialog"]'))
  })
})
