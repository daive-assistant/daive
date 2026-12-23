// @vitest-environment happy-dom
import { RegistryProvider } from "@effect/atom-react"
import { Effect, Layer, PubSub, Stream } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import {
  type AloneSight,
  type AutomationsView,
  type CatalogSnapshot,
  coreCatalogs,
  type Launchable,
  literal,
  Refused,
  type RuleView,
  seenOf,
  type TargetRef,
} from "../contracts/index.ts"
import { CatalogRegistry } from "../i18n/index.ts"
import { I18nProvider } from "../i18n/react.tsx"
import { componentsCatalogs } from "../ui/index.ts"
import { AloneSwitch } from "./AloneSwitch.tsx"
import { DaiveClient } from "./client.ts"
import { sdkWebCatalogs } from "./messages.ts"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [...coreCatalogs, ...componentsCatalogs, ...sdkWebCatalogs]) {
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

const FIX = { kind: "agent", name: "fix-ci" } as const

const LAUNCHABLE = {
  subject: FIX,
  digest: "d2",
  label: literal("Fix the CI"),
  description: literal("Fixes it."),
  inputs: [{ name: "tone", type: "string", label: literal("tone") }],
  outputs: [],
  bindings: [],
  placement: { _tag: "Here" },
  effects: "external",
  issues: [],
  editor: "/p/agents/fix-ci",
} as unknown as Launchable

const CATALOG = {
  targetKinds: [],
  actionKinds: [{ kind: "agent", plugin: "agents", label: literal("Agent") }],
  operations: [],
  functions: [],
  stores: [],
  tools: [],
  launchables: [LAUNCHABLE],
  unlisted: [],
  schemas: [],
  variables: [],
} as unknown as CatalogSnapshot

const SIGHT: AloneSight = {
  subject: FIX,
  digest: "d2",
  inputs: { tone: "short" },
  on: ["gitlab.merge_request.pipelineFailed"],
  where: { status: "failed" },
  whereOn: {},
  workspace: "api",
}

const rule = (more: Partial<RuleView> = {}): RuleView => ({
  id: "fix-ci",
  name: "Fix red pipelines",
  enabled: true,
  on: SIGHT.on,
  where: SIGHT.where,
  subject: FIX,
  inputs: SIGHT.inputs,
  workspace: "api",
  owner: "agents",
  since: 1,
  createdAt: 1,
  updatedAt: 1,
  allowed: null,
  standing: "ask",
  sight: SIGHT,
  ...more,
})

/** A server that says the rules, then what the test sends, and keeps what it was asked. */
const fakeDaive = (
  rules: ReadonlyArray<RuleView>,
  answer: (tag: string) => Effect.Effect<void, Refused> = () => Effect.void,
) => {
  const pubsub = Effect.runSync(PubSub.unbounded<AutomationsView>())
  const asked: Array<readonly [string, unknown]> = []
  const client = (tag: string, payload: unknown) => {
    switch (tag) {
      case "WatchAutomations":
        return Stream.concat(Stream.make({ rules, firings: [] }), Stream.fromPubSub(pubsub))
      case "WatchCatalog":
        return Stream.concat(Stream.make(CATALOG), Stream.never)
      case "WatchEventKinds":
        return Stream.concat(
          Stream.make([
            {
              name: "gitlab.merge_request.pipelineFailed",
              owner: "gitlab",
              label: literal("Pipeline failed"),
              description: "",
              data: { fields: {} },
              entity: "gitlab.merge_request",
              version: 1,
            },
            {
              name: "chat.message",
              owner: "chat",
              label: literal("A message"),
              description: "",
              data: { record: { room: "string", author: "string" } },
              ids: { room: "chat.room" },
              version: 1,
            },
          ]),
          Stream.never,
        )
      case "WatchWorkspaces":
        return Stream.concat(Stream.make([{ id: "api", name: "api" }]), Stream.never)
      case "WatchTargets":
        return Stream.concat(
          Stream.make(
            (payload as { readonly refs: ReadonlyArray<TargetRef> }).refs.map((ref) =>
              ref.id === "C0INCIDENTS"
                ? { _tag: "Found", snapshot: { ref, label: "#incidents" } }
                : { _tag: "Missing", ref, message: literal("Gone") },
            ),
          ),
          Stream.never,
        )
      case "WatchPlugins":
        return Stream.concat(Stream.make([]), Stream.never)
      default:
        asked.push([tag, payload])
        return answer(tag)
    }
  }
  return {
    asked,
    layer: Layer.succeed(DaiveClient, client as unknown as DaiveClient["Service"]),
    send: async (next: ReadonlyArray<RuleView>) => {
      await act(async () => {
        Effect.runSync(PubSub.publish(pubsub, { rules: next, firings: [] }))
      })
      await settle()
    },
  }
}

const mount = async (fake: ReturnType<typeof fakeDaive>, id = "fix-ci") => {
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider initialValues={[[DaiveClient.runtime.layer as never, fake.layer]]}>
        <I18nProvider language="en" registry={catalogs}>
          <AloneSwitch owner="agents" rule={id} />
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return container
}

const radio = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((one) =>
    one.textContent?.includes(label),
  )

const click = async (element: HTMLElement | undefined) => {
  await act(async () => element?.click())
  await settle()
}

describe("AloneSwitch", () => {
  it("draws nothing until the plugin saved its rule", async () => {
    const container = await mount(fakeDaive([]))
    expect(container.textContent).toBe("")
  })

  it("draws the two cards and what would start alone, whole", async () => {
    const container = await mount(fakeDaive([rule()]))
    expect(radio(container, "Asks me first")?.getAttribute("aria-checked")).toBe("true")
    expect(radio(container, "Alone")?.getAttribute("aria-checked")).toBe("false")
    const text = container.textContent ?? ""
    expect(text).toContain("What would start alone")
    expect(text).toContain("“Pipeline failed”, where status is “failed”")
    expect(text).toContain("“Fix the CI”")
    expect(text).toContain("this version")
    expect(text).toContain("tone = “short”")
    expect(container.querySelector('a[href="#/p/agents/fix-ci"]')?.textContent).toBe(
      "See the action",
    )
  })

  it("names the target a condition holds by its id, beside it, on the same fingerprint", async () => {
    const chat = (room: string): AloneSight => ({
      ...SIGHT,
      on: ["chat.message"],
      where: { room, author: "C0INCIDENTS" },
    })
    const sight = chat("C0INCIDENTS")
    const fake = fakeDaive([rule({ sight })])
    const container = await mount(fake)
    // The field that holds a room's id, and no other of the same value.
    expect(container.textContent).toContain(
      "where room is #incidents (“C0INCIDENTS”) and author is “C0INCIDENTS”",
    )
    await click(radio(container, "Alone"))
    expect(fake.asked).toEqual([
      ["AllowAlone", { owner: "agents", rule: "fix-ci", seen: seenOf(sight) }],
    ])
    const gone = await mount(fakeDaive([rule({ sight: chat("C0GONE") })]))
    expect(gone.textContent).toContain("where room is “C0GONE” and")
  })

  it("says yes on the fingerprint of the sight it draws, and says it once done", async () => {
    const fake = fakeDaive([rule()])
    const container = await mount(fake)
    await click(radio(container, "Alone"))
    expect(fake.asked).toEqual([
      ["AllowAlone", { owner: "agents", rule: "fix-ci", seen: seenOf(SIGHT) }],
    ])
    expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe(
      "“Fix red pipelines” starts alone",
    )
    await fake.send([rule({ allowed: { at: 1, saw: SIGHT }, standing: "alone" })])
    expect(radio(container, "Alone")?.getAttribute("aria-checked")).toBe("true")
    await click(radio(container, "Asks me first"))
    expect(fake.asked.at(-1)).toEqual(["AskFirst", { owner: "agents", rule: "fix-ci" }])
  })

  it("puts the choice back and says why when the core refuses what I saw", async () => {
    const fake = fakeDaive([rule()], () =>
      Effect.fail(new Refused({ message: literal("It changed while I was looking.") })),
    )
    const container = await mount(fake)
    await click(radio(container, "Alone"))
    expect(radio(container, "Asks me first")?.getAttribute("aria-checked")).toBe("true")
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "It changed while I was looking.",
    )
  })

  it("asks me first again when what I allowed changed, and says what changed", async () => {
    const saw: AloneSight = { ...SIGHT, digest: "d1", inputs: { tone: "detailed" } }
    const container = await mount(
      fakeDaive([rule({ allowed: { at: Date.UTC(2026, 11, 3), saw }, standing: "changed" })]),
    )
    expect(radio(container, "Asks me first")?.getAttribute("aria-checked")).toBe("true")
    const text = container.textContent ?? ""
    expect(text).toContain("It no longer starts alone: something changed since my yes of Dec 3")
    expect(text).toContain("“Fix the CI” was edited")
    expect(text).toContain("“detailed” → “short”")
  })

  it("draws how it gathers and its own daily cap, and what changed of each", async () => {
    const gather = { quietMs: 60_000, atMostMs: 300_000 }
    const sight: AloneSight = { ...SIGHT, gather, perDay: 40 }
    const drawn = (saw: AloneSight) =>
      mount(fakeDaive([rule({ sight, allowed: { at: 1, saw }, standing: "changed" })])).then(
        (container) => container.textContent ?? "",
      )
    const fromNone = await drawn(SIGHT)
    expect(fromNone).toContain("Starts at each event → Waits until it is quiet for 1m, at most 5m")
    expect(fromNone).toContain("The limit of Settings › Automations → At most 40 a day")
    const other = await drawn({ ...sight, gather: { ...gather, quietMs: 30_000 }, perDay: 20 })
    expect(other).toContain(
      "quiet for 30s, at most 5m → Waits until it is quiet for 1m, at most 5m",
    )
    expect(other).toContain("At most 20 a day → At most 40 a day")
    // The sight itself says both; one without them says neither.
    const same = await drawn(sight)
    expect(same).toContain("Waits until it is quiet for 1m, at most 5m")
    expect(same).toContain("At most 40 a day")
    const bare = await mount(fakeDaive([rule()]))
    expect(bare.textContent).not.toContain("quiet for")
    expect(bare.textContent).not.toContain("a day")
  })

  it("keeps Alone off while its action is not known to Daive", async () => {
    const container = await mount(
      fakeDaive([rule({ allowed: { at: 1, saw: SIGHT }, standing: "unknown", sight: null })]),
    )
    const alone = radio(container, "Alone")
    expect(alone?.hasAttribute("disabled")).toBe(true)
    expect(alone?.textContent).toContain("Its action is not known to Daive now.")
  })
})
