import {
  conversation,
  defineCue,
  defineSandboxPlugin,
  SandboxControl,
  sourceFile,
  step,
} from "@daive/sdk/sandbox"
import { Effect, FileSystem, Path } from "effect"
import { VsCode } from "../shared/index.ts"

/**
 * The repository Claude edits in `ready`. Not `api`: every sandbox's `ready` already makes a
 * repository of that name (the core's), in the same folder.
 */
export const REPO = "webhooks"

/** The branch of the work under way, and the title of the session held in its worktree. */
export const BRANCH = "feat/webhook-signature"
export const SESSION_TITLE = "Sign the outgoing webhooks"

/** The file Claude signs, 60 lines in `ready`. */
export const WEBHOOKS_FILE = "src/webhooks.ts"
export const TEST_FILE = "test/webhooks.test.ts"

/** What the fake `code` writes each call to, in the sandbox's user home. */
export const CODE_CALLS = "code-calls.jsonl"

const lines = (...all: ReadonlyArray<string>) => `${all.join("\n")}\n`

/** `src/webhooks.ts`: 60 lines, the body sent unsigned from one place (`send`). */
export const WEBHOOKS = lines(
  'import { createHmac } from "node:crypto"',
  "",
  "/** An event the API tells its receivers about. */",
  "export interface WebhookEvent {",
  "  readonly id: string",
  "  readonly type: string",
  "  readonly at: number",
  "  readonly data: Readonly<Record<string, unknown>>",
  "}",
  "",
  "/** A receiver of the events, as its owner registered it. */",
  "export interface Receiver {",
  "  readonly url: string",
  "  readonly secret: string",
  "  readonly types: ReadonlyArray<string>",
  "}",
  "",
  "/** The clock the webhooks read, replaced in the tests. */",
  "export const clock = { now: () => Date.now() }",
  "",
  "/** The signature of `body` sent at `stamp`, with the receiver's secret. */",
  "export const hmac = (secret: string, stamp: string, body: string): string =>",
  // biome-ignore lint/suspicious/noTemplateCurlyInString: a line of the seeded file, as written
  '  createHmac("sha256", secret).update(`${stamp}.${body}`).digest("hex")',
  "",
  "/** Whether `receiver` wants events of `type`. */",
  "export const wants = (receiver: Receiver, type: string): boolean =>",
  "  receiver.types.length === 0 || receiver.types.includes(type)",
  "",
  "/** Sends `body` to `url` with `headers`; the answer's status. */",
  "const post = async (url: string, body: string, headers: Record<string, string>) => {",
  '  const response = await fetch(url, { method: "POST", body, headers })',
  "  return response.status",
  "}",
  "",
  "/** Sends `event` to `receiver`, once. */",
  "export const send = async (receiver: Receiver, event: WebhookEvent) => {",
  "  const secret = receiver.secret",
  "  const body = JSON.stringify(event)",
  "  // The one place the body leaves from.",
  '  const headers: Record<string, string> = { "content-type": "application/json" }',
  "  return post(receiver.url, body, headers)",
  "}",
  "",
  "/** How many times a failed delivery is tried again. */",
  "export const RETRIES = 3",
  "",
  "/** Sends `event` to every receiver that wants it; the receivers that failed. */",
  "export const deliver = async (receivers: ReadonlyArray<Receiver>, event: WebhookEvent) => {",
  "  const failed: Array<Receiver> = []",
  "  for (const receiver of receivers) {",
  "    if (!wants(receiver, event.type)) continue",
  "    let status = 0",
  "    for (let attempt = 0; attempt <= RETRIES && status !== 200; attempt++) {",
  "      status = await send(receiver, event)",
  "    }",
  "    if (status !== 200) failed.push(receiver)",
  "  }",
  "  return failed",
  "}",
  "export default deliver",
)

/** `test/webhooks.test.ts`, before Claude adds the signature's test. */
const WEBHOOKS_TEST = lines(
  'import assert from "node:assert"',
  'import { test } from "node:test"',
  'import { wants } from "../src/webhooks.ts"',
  "",
  'test("a receiver of no type wants every event", () => {',
  '  assert.ok(wants({ url: "http://receiver", secret: "s", types: [] }, "paid"))',
  "})",
)

/** The first edit: lines 41 to 43 of `src/webhooks.ts` sign the body. */
export const SIGN = {
  file: WEBHOOKS_FILE,
  old: lines(
    '  const headers: Record<string, string> = { "content-type": "application/json" }',
    "  return post(receiver.url, body, headers)",
  ),
  new: lines(
    '  const headers: Record<string, string> = { "content-type": "application/json" }',
    "  const stamp = String(clock.now())",
    "  const mac = hmac(secret, stamp, body)",
    '  headers["x-signature"] = mac',
    "  return post(receiver.url, body, headers)",
  ),
}

/** The second: any status of success is one. */
const ANY_SUCCESS = {
  file: WEBHOOKS_FILE,
  old: "    if (status !== 200) failed.push(receiver)",
  new: "    if (status < 200 || status >= 300) failed.push(receiver)",
}

/** The test of the signature. */
const SIGNATURE_TEST = {
  file: TEST_FILE,
  old: 'import { wants } from "../src/webhooks.ts"',
  new: 'import { hmac, wants } from "../src/webhooks.ts"\n\ntest("a signature depends on the stamp", () => {\n  assert.notStrictEqual(hmac("s", "1", "{}"), hmac("s", "2", "{}"))\n})',
}

/** After `go-on`: twelve lines above the signed ones, which move them down. */
const VERIFY = {
  file: WEBHOOKS_FILE,
  old: "export const clock = { now: () => Date.now() }\n",
  new: lines(
    "export const clock = { now: () => Date.now() }",
    "",
    "/** How old a signed request may be, in milliseconds. */",
    "export const TOLERANCE = 5 * 60 * 1000",
    "",
    "/** Whether `mac` signs `body` sent at `stamp`, recently enough. */",
    "export const verify = (secret: string, stamp: string, body: string, mac: string) => {",
    "  const age = clock.now() - Number(stamp)",
    "  if (!Number.isFinite(age) || age > TOLERANCE) return false",
    "  return hmac(secret, stamp, body) === mac",
    "}",
    "",
    'export const SIGNATURE_HEADER = "x-signature"',
  ),
}

/** What the scripted conversation `signs-webhooks` waits for before its last edit. */
const goOn = defineCue({
  name: "go-on",
  description: "Claude goes on with the webhooks",
  routes: ["/*"],
  run: () => Effect.void,
})

/** The edits of `follows-claude`: one on each file at first, then one after each cue. */
const MORE_RETRIES = {
  file: WEBHOOKS_FILE,
  old: "export const RETRIES = 3",
  new: "export const RETRIES = 5",
}
const TEST_IMPORT = {
  file: TEST_FILE,
  old: 'import { wants } from "../src/webhooks.ts"',
  new: 'import { clock, wants } from "../src/webhooks.ts"',
}
const NAMED_FAILED = {
  file: WEBHOOKS_FILE,
  old: "  const failed: Array<Receiver> = []",
  new: "  const failed: Array<Receiver> = [] // the receivers that never answered",
}
const SECOND_ASSERT = {
  file: TEST_FILE,
  old: '  assert.ok(wants({ url: "http://receiver", secret: "s", types: [] }, "paid"))',
  new: '  assert.ok(wants({ url: "http://receiver", secret: "s", types: [] }, "paid"))\n  assert.ok(wants({ url: "http://receiver", secret: "s", types: ["paid"] }, "paid"))',
}
const NAMED_ENTRY = {
  file: WEBHOOKS_FILE,
  old: "export default deliver",
  new: "export default deliver // the one entry of the webhooks",
}

const whilePaused = defineCue({
  name: "edit-while-paused",
  description: "Claude edits a file while I am typing in the editor",
  routes: ["/*"],
  run: () => Effect.void,
})
const afterResume = defineCue({
  name: "edit-after-resume",
  description: "Claude edits a file after I follow it again",
  routes: ["/*"],
  run: () => Effect.void,
})
const whileUnsaved = defineCue({
  name: "edit-while-unsaved",
  description: "Claude edits a file where I have text I have not saved",
  routes: ["/*"],
  run: () => Effect.void,
})

/** What the fake code-server writes what it did to, in the sandbox's user home. */
export const CODE_SERVER_LOG = "code-server.jsonl"

/** Writes `name` in the sandbox's user home: what the fake code-server watches for. */
const markInUserHome = (name: string, text = "") =>
  Effect.gen(function* () {
    const control = yield* SandboxControl
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* fs.writeFileString(path.join(control.userHome, name), text)
  })

/** code-server beside the conversation ends at once, badly: reopening starts it again. */
const editorCrashes = defineCue({
  name: "editor-crashes",
  description: "VS Code beside the conversation crashes",
  routes: ["/*"],
  run: () => markInUserHome(".code-server-crash"),
})

/** code-server is uninstalled: the one that runs ends, and the next look finds none. */
const codeServerGone = defineCue({
  name: "code-server-gone",
  description: "code-server is uninstalled",
  routes: ["/*"],
  run: () => markInUserHome(".code-server-gone"),
})

/** The real code-server installs of a Mac, in the order the cue `real-code-server` tries them. */
export const REAL_CODE_SERVERS = ["/opt/homebrew/bin/code-server", "/usr/local/bin/code-server"]

/**
 * For the author's own trial alone, never a builder's: the fake code-server runs the first real
 * one installed in its place (`.daive-real-code-server`). Nothing when none is installed.
 */
const realCodeServer = defineCue({
  name: "real-code-server",
  description: "VS Code beside the conversation runs the real code-server (the author's trial)",
  routes: ["/*"],
  run: () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      for (const program of REAL_CODE_SERVERS) {
        if (yield* fs.exists(program).pipe(Effect.orElseSucceed(() => false))) {
          return yield* markInUserHome(".daive-real-code-server", `${program}\n`)
        }
      }
    }),
})

/**
 * Only the sandbox loads this. A fake `code` stands for VS Code's command, a fake `code-server`
 * for VS Code served beside the conversation. `ready` adds the
 * repository `webhooks`, whose `src/webhooks.ts` has 60 lines, with the branch
 * `feat/webhook-signature`, and holds « Sign the outgoing webhooks » in a worktree of its own.
 * `signs-webhooks` says one sentence, edits `src/webhooks.ts` twice (the first writes its lines 41
 * to 43) and the test once, waits for `go-on`, then writes twelve lines above the signed ones.
 * `follows-claude` edits a file and another, then one edit after each of three cues: the editor
 * beside follows, stops at my key, follows again, and leaves the file I have not saved alone.
 */
export default defineSandboxPlugin(VsCode, {
  clis: [
    { name: "code", program: sourceFile(import.meta.url, "../runtime/fakes/code") },
    { name: "code-server", program: sourceFile(import.meta.url, "../runtime/fakes/code-server") },
  ],
  seed: (seed) =>
    Effect.gen(function* () {
      if (seed.profile !== "ready") return
      const folder = yield* seed.repos.create({
        name: REPO,
        files: { [WEBHOOKS_FILE]: WEBHOOKS, [TEST_FILE]: WEBHOOKS_TEST },
        branches: [
          {
            name: BRANCH,
            pushed: true,
            files: { "docs/signature.md": "# Signature\n\nEvery webhook will be signed.\n" },
          },
        ],
      })
      const workspace = yield* seed.workspaces.add({ path: folder, name: REPO })
      yield* seed.sessions.create({ workspace: workspace.id, title: SESSION_TITLE, isolated: true })
    }),
  cues: [
    goOn,
    whilePaused,
    afterResume,
    whileUnsaved,
    editorCrashes,
    codeServerGone,
    realCodeServer,
  ],
  conversations: [
    conversation("signs-webhooks", {
      turns: [
        [
          step.say(
            "The body is sent unsigned from one place. I sign it there with the shared secret.",
          ),
          step.edit(SIGN),
          step.edit(ANY_SUCCESS),
          step.edit(SIGNATURE_TEST),
          step.waitCue(goOn),
          step.edit(VERIFY),
          step.say("The receivers can check the signature now."),
        ],
      ],
    }),
    // The editor beside follows these: a file, then another; then what I do to the editor.
    conversation("follows-claude", {
      turns: [
        [
          step.say("I raise the retries, and test the clock."),
          step.edit(MORE_RETRIES),
          step.edit(TEST_IMPORT),
          step.waitCue(whilePaused),
          step.edit(NAMED_FAILED),
          step.waitCue(afterResume),
          step.edit(SECOND_ASSERT),
          step.waitCue(whileUnsaved),
          step.edit(NAMED_ENTRY),
          step.say("The webhooks are done."),
        ],
      ],
    }),
  ],
})
