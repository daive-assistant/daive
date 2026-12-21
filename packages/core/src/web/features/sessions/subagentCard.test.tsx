// @vitest-environment happy-dom
import {
  literal,
  ME_GRANT,
  PermissionAsked,
  PermissionRequest,
  Session,
  SessionEntry,
  type SessionEvent,
  type SubagentDraft,
  ToolUse,
  UserMessage,
} from "@daive/sdk/contracts"
import { afterEach, assert, describe, it } from "@effect/vitest"
import { act } from "react"
import SessionPage from "./pages/SessionPage.tsx"
import { cleanup, makeFakeDaive, mountOn, settle } from "./redrawsHarness.tsx"

const ASKED = "Rebase fix-login-redirect onto main. Keep my change to ci/build.yml."

const draft = (patch: Partial<SubagentDraft> = {}): SubagentDraft => ({
  key: "rebase",
  subject: { kind: "agent", name: "rebase" },
  label: literal("Rebase"),
  description: literal("Rebases a branch."),
  target: { kind: "gitlab.merge_request", id: "1042", label: "team/api!42" },
  where: { folder: "/work/api", branch: "main", wants: "fix-login-redirect", apart: true },
  shadowed: false,
  says: "Rebase onto main, keep the CI fix",
  asked: ASKED,
  because: null,
  aloneUsed: false,
  gone: false,
  ...patch,
})

const request = (subagent: SubagentDraft) =>
  new PermissionRequest({
    id: "r1",
    tool: "Agent",
    input: { subagent_type: "rebase", description: subagent.says, prompt: subagent.asked },
    title: null,
    reason: null,
    preview: null,
    grants: [],
    subagent,
  })

const session = (pending: ReadonlyArray<PermissionRequest>) =>
  new Session({
    id: "s1",
    title: "Fix the pipeline",
    cwd: "/work/api",
    status: "waiting",
    model: "opus",
    effort: "high",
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
    live: true,
    pending,
    queued: [],
    costUsd: 0.42,
    lastWords: null,
    lastTool: null,
    context: null,
    receipt: null,
  })

const numbered = (events: ReadonlyArray<SessionEvent>) =>
  events.map((event, index) => new SessionEntry({ seq: index + 1, at: index, event }))

const calling = (asked: PermissionRequest) =>
  numbered([
    new UserMessage({ text: "Fix the pipeline of !42." }),
    new ToolUse({ id: "r1", tool: "Agent", input: asked.input }),
    new PermissionAsked({ request: asked }),
  ])

const buttonOf = (root: Element | null, words: string) =>
  [...(root?.querySelectorAll("button") ?? [])].find(
    (button) => button.textContent?.trim() === words,
  )

const click = async (element: Element | null | undefined) => {
  assert.isNotNull(element ?? null)
  await act(async () => (element as HTMLElement).click())
  await settle()
}

/** Types `value` in the textarea `field`, as React reads a change. */
const typeIn = async (field: HTMLTextAreaElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
  await act(async () => {
    setter?.call(field, value)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

afterEach(cleanup)

describe("the card of a subagent", () => {
  it("shows who, on what and where, and my yes gives it the task as I changed it", async () => {
    const fake = makeFakeDaive()
    fake.answer("AnswerPermission", () => undefined)
    const asked = request(draft())
    await fake.setSessions([session([asked])])
    await fake.addEntries("s1", calling(asked))
    const { container } = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)

    const text = container.textContent ?? ""
    assert.include(text, "Claude wants to run a subagent")
    assert.include(text, "agent · rebase")
    assert.include(text, "on team/api!42")
    assert.include(text, "This folder is on main, not fix-login-redirect.")
    assert.include(text, "Same rights as this session: Ask me.")
    const field = container.querySelector("textarea")
    assert.strictEqual(field?.value, ASKED)
    if (field === null) return

    // Unchanged, my yes sends no task of mine.
    await typeIn(field, `${ASKED} Do not push.`)
    assert.include(container.textContent ?? "", "Changed by me. Rebase gets the task as I left it.")
    await click(buttonOf(container, "Back to Claude's"))
    assert.strictEqual(container.querySelector("textarea")?.value, ASKED)
    await typeIn(field, `${ASKED} Do not push.`)
    await click(buttonOf(container, "Run Rebase"))
    const [sent] = fake.calls("AnswerPermission") as ReadonlyArray<{
      readonly requestId: string
      readonly decision: { readonly _tag: string; readonly prompt?: string }
    }>
    assert.strictEqual(sent?.requestId, "r1")
    assert.deepStrictEqual(
      [sent?.decision._tag, sent?.decision.prompt],
      ["Allow", `${ASKED} Do not push.`],
    )
  })

  it("leaves only « Not now » once the agent is gone", async () => {
    const fake = makeFakeDaive()
    fake.answer("AnswerPermission", () => undefined)
    const asked = request(draft({ gone: true }))
    await fake.setSessions([session([asked])])
    await fake.addEntries("s1", calling(asked))
    const { container } = await mountOn(fake, <SessionPage params={{ id: "s1" }} />)

    assert.include(container.textContent ?? "", "This agent is no longer in Daive.")
    assert.isUndefined(buttonOf(container, "Run Rebase"))
    await click(buttonOf(container, "Not now"))
    const [sent] = fake.calls("AnswerPermission") as ReadonlyArray<{
      readonly decision: { readonly _tag: string }
    }>
    assert.strictEqual(sent?.decision._tag, "Deny")
  })
})
