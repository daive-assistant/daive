// @vitest-environment happy-dom
import {
  type CheckFreshness,
  type CheckRound,
  coreCatalogs,
  literal,
  ME_GRANT,
  type Run,
  type RunChecksEvent,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { I18nProvider } from "@daive/sdk/i18n/react"
import { componentsCatalogs } from "@daive/sdk/ui"
import { DaiveClient, sdkWebCatalogs } from "@daive/sdk/web"
import { RegistryProvider } from "@effect/atom-react"
import { Effect, Layer, Stream } from "effect"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"
import { RunsWebMessages } from "../messages.ts"
import { CheckCard } from "./CheckCard.tsx"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const catalogs = new CatalogRegistry()
for (const catalog of [
  ...coreCatalogs,
  ...componentsCatalogs,
  ...sdkWebCatalogs,
  RunsWebMessages,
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

const run = (more: Partial<Run> = {}): Run => ({
  id: "r1",
  subject: { kind: "agent", name: "fix-the-total" },
  digest: "d",
  label: literal("Fix the total"),
  targets: {},
  placement: { workspace: "billing", checkout: { _tag: "Main" }, path: "/tmp/billing" },
  launchedBy: { _tag: "Me" },
  parent: null,
  paused: false,
  abandoning: false,
  sessions: [],
  status: "failed",
  waits: [],
  waitingForMe: false,
  readOutside: false,
  result: null,
  produced: [],
  error: null,
  exit: null,
  limit: null,
  usage: null,
  hold: null,
  claims: { folder: null, target: null, claude: false },
  group: null,
  tell: null,
  receipt: null,
  checked: { state: "failed", why: null, current: null, repairAsked: false },
  now: null,
  createdAt: 1,
  startedAt: 1,
  endedAt: 2,
  updatedAt: 2,
  grant: ME_GRANT,
  request: {
    subject: { kind: "agent", name: "fix-the-total" },
    targets: {},
    inputs: {},
    workspace: null,
    seen: "s",
  },
  inputs: [],
  outputs: {},
  fromParent: null,
  page: null,
  base: null,
  changed: null,
  checks: {
    commands: [
      { name: "test", run: "node --test" },
      { name: "types", run: "true" },
    ],
  },
  outputForm: null,
  declared: null,
  ...more,
})

const ROUND: CheckRound = {
  n: 1,
  at: 1,
  state: "failed",
  attempts: [
    {
      name: "test",
      run: "node --test",
      end: { _tag: "Exited", code: 1 },
      durationMs: 1200,
      stdout: "not ok 1 - rounds the total once\u202E",
      stderr: "",
      second: null,
    },
    {
      name: "types",
      run: "true",
      end: { _tag: "Exited", code: 0 },
      durationMs: 10,
      stdout: "",
      stderr: "",
      second: null,
    },
  ],
  before: null,
  after: null,
  moved: [],
  partial: false,
}

/**
 * A server whose `WatchRunChecks` sends `events`, or fails with `failure`, and whose
 * `ReadCheckFreshness` answers `freshness` (never, without one).
 */
const mount = async (
  watch: Stream.Stream<RunChecksEvent, unknown>,
  shown: Run,
  freshness?: CheckFreshness,
) => {
  const client = (tag: string) =>
    tag === "WatchRunChecks"
      ? watch
      : tag === "ReadCheckFreshness" && freshness !== undefined
        ? Effect.succeed(freshness)
        : Effect.never
  const container = document.createElement("div")
  document.body.append(container)
  const root = createRoot(container)
  roots.add(root)
  await act(async () =>
    root.render(
      <RegistryProvider
        initialValues={[
          [
            DaiveClient.runtime.layer as never,
            Layer.succeed(DaiveClient, client as unknown as DaiveClient["Service"]),
          ],
        ]}
      >
        <I18nProvider language="en" registry={catalogs}>
          <CheckCard run={shown} />
        </I18nProvider>
      </RegistryProvider>,
    ),
  )
  await settle()
  return container
}

describe("the card « Checked by Daive »", () => {
  it("shows a skeleton until the checks are read", async () => {
    const container = await mount(Stream.never, run())
    expect(container.textContent).toContain("Checked by Daive")
    expect(container.textContent).toContain("Checks failed")
    expect(container.querySelector("[role=log]")).toBeNull()
  })

  it("unfolds the command that failed, what it printed as plain text, the other folded", async () => {
    const container = await mount(
      Stream.concat(
        Stream.make({ _tag: "Kept", checks: { rounds: [ROUND], repair: null } } as const),
        Stream.never,
      ),
      run(),
    )
    const buttons = [...container.querySelectorAll("button[aria-expanded]")]
    expect(buttons.map((one) => one.getAttribute("aria-expanded"))).toEqual(["true", "false"])
    expect(container.textContent).toContain("exit 1")
    const logs = [...container.querySelectorAll("[role=log]")].map((one) => one.textContent)
    expect(logs[0]).toBe("not ok 1 - rounds the total once")
  })

  it("tells the one repair after the round it followed, its session and why it did not finish", async () => {
    const passed: CheckRound = {
      ...ROUND,
      n: 2,
      state: "passed",
      attempts: ROUND.attempts.map((one) => ({ ...one, end: { _tag: "Exited", code: 0 } })),
    }
    const repair = {
      at: 1,
      afterRound: 1,
      session: "s1",
      failed: ["test"],
      error: literal("Claude hit its limit."),
      changed: null,
    }
    const container = await mount(
      Stream.concat(
        Stream.make({ _tag: "Kept", checks: { rounds: [ROUND, passed], repair } } as const),
        Stream.never,
      ),
      run({
        status: "succeeded",
        checked: { state: "repaired", why: null, current: null, repairAsked: true },
      }),
    )
    const text = container.textContent ?? ""
    expect(text).toContain("Passed after one repair")
    expect(text).toContain("Repair · Claude got what test printed")
    expect(text).toContain("Claude could not finish the repair: Claude hit its limit.")
    expect(text.indexOf("Round 1")).toBeLessThan(text.indexOf("Repair ·"))
    expect(text.indexOf("Repair ·")).toBeLessThan(text.indexOf("Round 2"))
    expect(container.querySelector("a")?.getAttribute("href")).toContain("/sessions/s1")
  })

  it("ends with what Daive saw of its sessions, since it takes the place of their card", async () => {
    const container = await mount(
      Stream.never,
      run({
        receipt: {
          signal: "fresh",
          files: 2,
          ran: 6,
          failed: 1,
          editedAfter: [],
          editedAfterCount: 0,
          check: null,
        },
      }),
    )
    const facts = container.querySelector("[data-testid=run-seen-facts]")
    expect(facts?.textContent).toContain("6 commands")
    expect(facts?.textContent).toContain("2 files")
    // Its facts only: the flag of the receipt is the checks' to say.
    expect(container.querySelector("[data-signal]")).toBeNull()
    expect(container.querySelector("section")?.lastElementChild).toBe(facts)
  })

  it("says the checks could not be read", async () => {
    const container = await mount(Stream.fail("down"), run())
    expect(container.textContent).toContain("The checks could not be read.")
  })

  it("warns that the repair changed a test, names it, and says the folder is still what it checked", async () => {
    const passed: CheckRound = {
      ...ROUND,
      n: 2,
      state: "passed",
      attempts: ROUND.attempts.map((one) => ({ ...one, end: { _tag: "Exited", code: 0 } })),
    }
    const repair = {
      at: 1,
      afterRound: 1,
      session: "s1",
      failed: ["test"],
      error: null,
      changed: { files: ["total.test.mjs", "total.mjs"], more: 0 },
    }
    const container = await mount(
      Stream.concat(
        Stream.make({ _tag: "Kept", checks: { rounds: [ROUND, passed], repair } } as const),
        Stream.never,
      ),
      run({
        status: "succeeded",
        checked: { state: "repaired", why: null, current: null, repairAsked: true },
      }),
      { _tag: "Same" },
    )
    const text = container.textContent ?? ""
    expect(text).toContain("The repair changed a test: total.test.mjs. Also total.mjs.")
    expect(container.querySelector("[data-testid=check-freshness]")?.textContent).toBe(
      "Still the files it checked",
    )
  })

  it("names the files that changed since the last round", async () => {
    const container = await mount(
      Stream.concat(
        Stream.make({ _tag: "Kept", checks: { rounds: [ROUND], repair: null } } as const),
        Stream.never,
      ),
      run(),
      { _tag: "Changed", files: ["total.mjs", "notes.md"], more: 0 },
    )
    expect(container.querySelector("[data-testid=check-freshness]")?.textContent).toBe(
      "2 files changed since: total.mjs, notes.md",
    )
  })
})
