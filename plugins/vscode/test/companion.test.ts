import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { CompanionMessages, VsCodeMessages } from "../src/messages.ts"
import type { ExtensionContext, VsCodeApi } from "../src/runtime/api.ts"
import { linesOf, RUNTIME_WORDS, rendezvousFoldersOf, wordOf } from "../src/runtime/client.ts"
import { FOLLOW_WORDS } from "../src/runtime/follow.ts"
import { commandLinkOf, lineWordsOf, WHY_WORDS } from "../src/runtime/why.ts"
import {
  lineOf,
  lineReader,
  toEditorOf,
  type FromEditor as WireFromEditor,
  type ToEditor as WireToEditor,
} from "../src/runtime/wire.ts"
import { SAID_WORDS } from "../src/server/application/Companions.ts"
import {
  companionPackageOf,
  moduleOf,
  RUNTIME_FILES,
  runtimeUrlsOf,
  wordsOf,
} from "../src/server/domain/manifest.ts"
import { FromEditor, ToEditor } from "../src/shared/companion.ts"

// Types, checked by the typecheck: VS Code's API (`@types/vscode`, through `vscode.d.ts`) is
// assignable to the narrow one of the runtime, and each side's messages to the other's.
export const apiOfVsCode = (vscode: DaiveVsCodeOfTypes): VsCodeApi => vscode
export const contextOfVsCode = (given: DaiveExtensionContextOfTypes): ExtensionContext => given
export const toWire = (message: typeof ToEditor.Encoded): WireToEditor => message
export const fromWire = (message: WireFromEditor): typeof FromEditor.Encoded => message

/** One message of each kind the extension sends, as its runtime writes them. */
const FROM_EDITOR: ReadonlyArray<WireFromEditor> = [
  {
    _tag: "Hello",
    v: 1,
    companion: "3fa9c1e0b2d4",
    window: "w1",
    beside: false,
    folders: ["/r/api"],
    app: "Visual Studio Code",
  },
  { _tag: "At", file: "/r/api/src/webhooks.ts", unsaved: 1, busy: true },
  { _tag: "Mention", file: "/r/api/src/webhooks.ts", from: 41, to: 43, turn: null },
  { _tag: "Back" },
  { _tag: "Show", session: "s1", seq: 12 },
  { _tag: "Opened", n: 3, ok: true, gone: false },
  { _tag: "Problems", file: "/r/api/a.ts", items: [{ line: 42, message: "No.", source: "ts" }] },
]

/** One message of each kind Daive sends, as the server's schemas make them. */
const TO_EDITOR: ReadonlyArray<typeof ToEditor.Type> = [
  { _tag: "Welcome", v: 1, project: "team" },
  { _tag: "Bye", reason: "version" },
  {
    _tag: "Open",
    n: 1,
    at: {
      file: "/r/api/src/webhooks.ts",
      line: 41,
      column: 1,
      endLine: 43,
      find: { text: "const stamp", offset: 1 },
      diffWith: "HEAD",
      toolUse: "t1",
    },
    focus: true,
  },
  {
    _tag: "Trail",
    session: "s1",
    title: "Sign the outgoing webhooks",
    reset: true,
    edits: [
      {
        session: "s1",
        toolUse: "t1",
        part: 0,
        seq: 7,
        turn: 1,
        at: 1,
        file: "/r/api/src/webhooks.ts",
        tool: "Edit",
        before: "a",
        after: "b",
        everywhere: false,
        created: false,
        why: { text: "The body is sent unsigned.", said: "claude" },
      },
    ],
  },
  { _tag: "Say", key: "openDaiveFirst", params: {} },
]

/** The runtime's modules as the repository holds them, made as the package carries them. */
const repositoryPackage = () =>
  companionPackageOf(
    Object.fromEntries(
      Object.entries(
        runtimeUrlsOf(new URL("../src/server/application/x.ts", import.meta.url).href),
      ).map(([name, url]) => [name, moduleOf(readFileSync(fileURLToPath(url), "utf8"), true)]),
    ),
    wordsOf(CompanionMessages),
  )

describe("what the extension and Daive say", () => {
  it("each message of the extension is read by the server's schemas, and back", () => {
    for (const message of FROM_EDITOR) {
      const read = Schema.decodeUnknownSync(FromEditor)(JSON.parse(lineOf(message)))
      expect(Schema.encodeSync(FromEditor)(read)).toEqual(message)
    }
  })

  it("each message of Daive is read by the extension as it was sent", () => {
    for (const message of TO_EDITOR) {
      const line = JSON.stringify(Schema.encodeSync(ToEditor)(message))
      expect(toEditorOf(line)).toEqual(Schema.encodeSync(ToEditor)(message))
    }
    expect(toEditorOf('{"_tag":"Later","x":1}')).toBeNull()
    expect(toEditorOf("not json")).toBeNull()
  })

  it("cuts lines, and closes past a line too long", () => {
    const read = lineReader(10)
    expect(read.push(Buffer.from('{"a":1}\n{"b"'))).toEqual(['{"a":1}'])
    expect(read.push(Buffer.from(":2}\n"))).toEqual(['{"b":2}'])
    expect(read.push(Buffer.from("x".repeat(11)))).toBeNull()
  })

  it("reads only daive-<uid>, unless DAIVE_COMPANION_DIR names a sandbox's", () => {
    expect(rendezvousFoldersOf({}, "/var/T/", 501)).toEqual(["/var/T/daive-501", "/tmp/daive-501"])
    expect(rendezvousFoldersOf({}, "/tmp", 501)).toEqual(["/tmp/daive-501"])
    expect(rendezvousFoldersOf({ DAIVE_COMPANION_DIR: "/t/x" }, "/tmp", 501)).toEqual(["/t/x"])
  })

  it("takes the selection's lines, or the cursor's", () => {
    const at = (line: number, character: number) => ({ line, character })
    expect(linesOf({ start: at(40, 0), end: at(42, 30) })).toEqual({ from: 41, to: 43 })
    expect(linesOf({ start: at(40, 0), end: at(43, 0) })).toEqual({ from: 41, to: 43 })
    expect(linesOf({ start: at(40, 5), end: at(40, 5) })).toEqual({ from: 41, to: 41 })
  })
})

describe("the words of the extension", () => {
  it("follow the copy's rules", () => {
    expect(copyIssues(VsCodeMessages)).toEqual([])
    expect(copyIssues(CompanionMessages)).toEqual([])
  })

  it("are in the package: every word the runtime and the server have it say", () => {
    const { files } = repositoryPackage()
    const words = JSON.parse(files.get("words.json") ?? "{}") as Record<string, string>
    for (const key of [...RUNTIME_WORDS, ...WHY_WORDS, ...FOLLOW_WORDS, ...SAID_WORDS])
      expect(Object.keys(words)).toContain(key)
    expect(wordOf(words, "openDaiveFirst")).toBe("Open Daive in a browser first")
    const nls = JSON.parse(files.get("package.nls.json") ?? "{}") as Record<string, string>
    const manifest = files.get("package.json") ?? ""
    for (const key of manifest.match(/%([^%"]+)%/g) ?? []) {
      expect(Object.keys(nls)).toContain(key.slice(1, -1))
    }
  })

  it("say why a line is here at its end: Claude's words, else my request", () => {
    const { files } = repositoryPackage()
    const words = JSON.parse(files.get("words.json") ?? "{}") as Record<string, string>
    const word = (key: string, params?: Readonly<Record<string, string>>) =>
      wordOf(words, key, params)
    const edit = TO_EDITOR.flatMap((message) => (message._tag === "Trail" ? message.edits : []))[0]
    if (edit === undefined) return expect.fail("no edit")
    expect(lineWordsOf(word, { ...edit, turn: 4 })).toBe(
      "Claude · turn 4 · The body is sent unsigned.",
    )
    expect(
      lineWordsOf(word, {
        ...edit,
        why: { text: "Sign the webhooks, and check the receivers, every one of them.", said: "me" },
      }),
    ).toBe("Claude · turn 1 · You asked: “Sign the webhooks, and check the receivers, eve…")
    expect(commandLinkOf("daive.show", { file: "/a b.ts", line: 3 })).toBe(
      `command:daive.show?${encodeURIComponent('[{"file":"/a b.ts","line":3}]')}`,
    )
  })

  it("leaves a parameter as {name}, for the runtime to fill", () => {
    expect(wordOf({ k: "Added to {session}" }, "k", { session: "Sign" })).toBe("Added to Sign")
    expect(wordOf({ k: "Added to {session}" }, "k")).toBe("Added to {session}")
  })
})

describe("the package, without a build step", () => {
  it("carries the runtime's modules, types stripped and imports made .js, never the fakes", () => {
    const { files } = repositoryPackage()
    for (const name of RUNTIME_FILES) expect(files.has(`${name}.js`)).toBe(true)
    expect([...files.keys()].some((path) => path.includes("fakes"))).toBe(false)
    const main = files.get("main.js") ?? ""
    expect(main).toContain('from "./client.js"')
    expect(main).not.toMatch(/\.ts["']/)
    expect(main).not.toMatch(/:\s*VsCodeApi/)
    expect(files.get("extension.cjs")).toContain('require("vscode")')
  })
})
