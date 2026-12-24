import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "@effect/vitest"
import { callFunction } from "../src/runtime/functions.ts"
import { callTool, ScriptToolError, TOOLS_PATH } from "../src/runtime/index.ts"
import { shown, textsOf, wordsOf } from "../src/runtime/words.ts"

/** The words of a `$` template, as a script writes it. */
const words = (strings: TemplateStringsArray, ...values: ReadonlyArray<unknown>) =>
  wordsOf(strings, values)

describe("wordsOf", () => {
  it("splits the text on white space", () => {
    expect(words`git  log\t--oneline\n-5`).toEqual(["git", "log", "--oneline", "-5"])
  })

  it("keeps a quoted word together, quotes left out, empty quotes one empty word", () => {
    expect(words`git commit -m "fix: the thing" ''`).toEqual([
      "git",
      "commit",
      "-m",
      "fix: the thing",
      "",
    ])
    expect(words`echo 'it"s' "it's"`).toEqual(["echo", 'it"s', "it's"])
  })

  it("keeps the character after a backslash as it is", () => {
    expect(words`echo a\\ b \\"c\\" end\\`).toEqual(["echo", "a b", '"c"', "end\\"])
  })

  it("makes each value one word, never syntax", () => {
    const branch = "main; rm -rf / $(whoami) `id` 'quoted'"
    expect(words`git log ${branch}`).toEqual(["git", "log", branch])
    expect(words`git diff ${"a b"}...HEAD`).toEqual(["git", "diff", "a b...HEAD"])
    expect(words`echo "${"x"} and ${"y"}"`).toEqual(["echo", "x and y"])
  })

  it("gives an array alone one word per element, and joined inside a word", () => {
    const files = ["a.ts", "b c.ts"]
    expect(words`git add ${files} --verbose`).toEqual(["git", "add", "a.ts", "b c.ts", "--verbose"])
    expect(words`echo --files=${files}`).toEqual(["echo", "--files=a.ts b c.ts"])
    expect(words`echo "${files}"`).toEqual(["echo", "a.ts b c.ts"])
    expect(words`echo ${[]} done`).toEqual(["echo", "done"])
  })

  it("reads null and undefined as the empty text, and numbers as text", () => {
    expect(words`echo ${null} ${undefined} ${42}`).toEqual(["echo", "", "", "42"])
  })

  it("refuses a quote that is not closed", () => {
    expect(() => words`echo "open`).toThrow('$: a " is not closed in the command.')
  })

  it("gives nothing for a template of white space", () => {
    expect(words`  `).toEqual([])
  })
})

describe("textsOf", () => {
  it("takes a text with an escape JavaScript does not know as it is written", () => {
    const strings = Object.assign([undefined, " -c"], { raw: ["grep \\d+ ", " -c"] })
    const texts = textsOf(strings as unknown as TemplateStringsArray)
    expect(texts).toEqual(["grep \\d+ ", " -c"])
    expect(wordsOf(texts, ["file.txt"])).toEqual(["grep", "d+", "file.txt", "-c"])
  })
})

describe("shown", () => {
  it("quotes a word only when the log would misread it", () => {
    expect(shown("status")).toBe("status")
    expect(shown("")).toBe("''")
    expect(shown("a b")).toBe("'a b'")
    expect(shown("it's")).toBe("'it'\\''s'")
    expect(shown("$HOME")).toBe("'$HOME'")
  })
})

/** What the test's socket received, and how it answers. */
interface Received {
  readonly method: string | undefined
  readonly url: string | undefined
  readonly contentType: string | undefined
  readonly body: string
}

const folder = mkdtempSync(join(tmpdir(), "daive-runtime-"))
const socketPath = join(folder, "tools.sock")
const received: Array<Received> = []
let respond: (body: string) => { readonly delay?: number; readonly text: string } = () => ({
  text: JSON.stringify({ ok: true, value: null }),
})
let server: Server
const savedTools = process.env.DAIVE_TOOLS

/** The calls the socket received, as `{ tool, args }`. */
const calls = () => received.map((one) => JSON.parse(one.body) as { tool: string; args: unknown })

/** Answers every call with `value`. */
const answering = (value: unknown) => {
  respond = () => ({ text: JSON.stringify({ ok: true, value }) })
}

beforeAll(async () => {
  server = createServer((request, response) => {
    const chunks: Array<Buffer> = []
    request.on("data", (chunk: Buffer) => chunks.push(chunk))
    request.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8")
      received.push({
        method: request.method,
        url: request.url,
        contentType: request.headers["content-type"],
        body,
      })
      const { delay, text } = respond(body)
      setTimeout(() => {
        response.writeHead(200, { "content-type": "application/json" })
        response.end(text)
      }, delay ?? 0)
    })
  })
  await new Promise<void>((resolve) => server.listen(socketPath, resolve))
  process.env.DAIVE_TOOLS = socketPath
})

afterEach(() => {
  received.length = 0
  answering(null)
  process.env.DAIVE_TOOLS = socketPath
})

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  if (savedTools === undefined) delete process.env.DAIVE_TOOLS
  else process.env.DAIVE_TOOLS = savedTools
  rmSync(folder, { recursive: true, force: true })
})

describe("callFunction", () => {
  it("calls a function on a reference, on a target, or on the run's own", async () => {
    answering({ markdown: "# MR" })
    expect(await callFunction("gitlab.get_merge_request", "team/api!42", {})).toEqual({
      markdown: "# MR",
    })
    const target = { kind: "gitlab.merge_request", id: "42", label: "team/api!42" }
    await callFunction("gitlab.post_review", target, { body: "LGTM" })
    await callFunction("gitlab.get_merge_request", null, {})
    expect(calls()).toEqual([
      {
        tool: "@function",
        args: { id: "gitlab.get_merge_request", target: "team/api!42", input: {} },
      },
      {
        tool: "@function",
        args: { id: "gitlab.post_review", target: "team/api!42", input: { body: "LGTM" } },
      },
      { tool: "@function", args: { id: "gitlab.get_merge_request", target: null, input: {} } },
    ])
  })
})

describe("callTool", () => {
  it("posts { tool, args } as JSON on the call path, and resolves the value", async () => {
    answering({ id: "run-1" })
    const value = await callTool("core.run", { id: "run-1" })
    expect(value).toEqual({ id: "run-1" })
    expect(received).toHaveLength(1)
    expect(received[0]?.method).toBe("POST")
    expect(received[0]?.url).toBe(TOOLS_PATH)
    expect(received[0]?.contentType).toBe("application/json")
    expect(calls()).toEqual([{ tool: "core.run", args: { id: "run-1" } }])
  })

  it("resolves null for an answer with no value", async () => {
    respond = () => ({ text: JSON.stringify({ ok: true }) })
    expect(await callTool("core.notify", { title: "Hi" })).toBeNull()
  })

  it("rejects with Daive's sentence when it refuses", async () => {
    respond = () => ({ text: JSON.stringify({ ok: false, error: "I said no to this write." }) })
    const error = await callTool("@function", { id: "gitlab.post_review" }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ScriptToolError)
    expect((error as ScriptToolError).message).toBe("I said no to this write.")
    expect((error as ScriptToolError).tool).toBe("@function")
  })

  it("rejects an answer that is not a call's", async () => {
    for (const text of ["not json", "[]", JSON.stringify({ ok: false }), ""]) {
      respond = () => ({ text })
      await expect(callTool("core.kinds")).rejects.toThrow(
        "Daive gave an answer that is not a call's.",
      )
    }
  })

  it("rejects outside Daive, before any call", async () => {
    delete process.env.DAIVE_TOOLS
    await expect(callTool("core.kinds")).rejects.toThrow("$DAIVE_TOOLS is not set")
    expect(received).toHaveLength(0)
  })

  it("rejects when the socket cannot be reached", async () => {
    process.env.DAIVE_TOOLS = join(folder, "missing.sock")
    const error = await callTool("core.kinds").catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ScriptToolError)
  })

  it("rejects what cannot be written as JSON, before any call", async () => {
    const loop: Record<string, unknown> = {}
    loop.self = loop
    await expect(callTool("core.state_set", { key: "k", value: loop })).rejects.toThrow(
      "cannot be written as JSON",
    )
    expect(received).toHaveLength(0)
  })

  it("keeps a held call open past an idle connection's timeout", async () => {
    respond = () => ({ delay: 5_500, text: JSON.stringify({ ok: true, value: "answered" }) })
    expect(await callTool("core.run_wait", { id: "run-1", timeout: 600 })).toBe("answered")
  }, 15_000)
})

describe("daive:core", () => {
  // `daive:core` reads its context and input once, when it is loaded, as in a script's process.
  let core: typeof import("../src/runtime/core.ts")
  const checkout = mkdtempSync(join(tmpdir(), "daive-checkout-"))

  beforeAll(async () => {
    const contextFile = join(folder, "context.json")
    const inputFile = join(folder, "input.json")
    writeFileSync(
      contextFile,
      JSON.stringify({
        program: "file:///script.ts",
        answer: join(folder, "answer.json"),
        cwd: checkout,
        target: { kind: "gitlab.merge_request", id: "42", label: "team/api!42", extra: true },
      }),
    )
    writeFileSync(inputFile, JSON.stringify({ branch: "main" }))
    const saved = { context: process.env.DAIVE_CONTEXT, input: process.env.DAIVE_INPUT }
    process.env.DAIVE_CONTEXT = contextFile
    process.env.DAIVE_INPUT = inputFile
    try {
      core = await import("../src/runtime/core.ts")
    } finally {
      if (saved.context === undefined) delete process.env.DAIVE_CONTEXT
      else process.env.DAIVE_CONTEXT = saved.context
      if (saved.input === undefined) delete process.env.DAIVE_INPUT
      else process.env.DAIVE_INPUT = saved.input
    }
  })

  afterAll(() => {
    rmSync(checkout, { recursive: true, force: true })
  })

  it("reads the execution's input, target and folder", () => {
    expect(core.input).toEqual({ branch: "main" })
    expect(core.target).toEqual({ kind: "gitlab.merge_request", id: "42", label: "team/api!42" })
    expect(core.cwd).toBe(checkout)
    expect(core.daive.input).toBe(core.input)
    expect(Object.isFrozen(core.daive)).toBe(true)
  })

  it("gives its functions and no others", () => {
    expect(Object.keys(core.daive).sort()).toEqual(
      [
        "$",
        "actions",
        "ask",
        "cwd",
        "dryRun",
        "exec",
        "git",
        "input",
        "log",
        "notify",
        "pageRun",
        "recordEvent",
        "runs",
        "scripts",
        "secrets",
        "state",
        "stores",
        "target",
        "targets",
      ].sort(),
    )
    expect(core.default).toBe(core.daive)
  })

  it("hands over a request that names a secret as it is, and gives a Response back", async () => {
    answering({
      status: 201,
      headers: { "content-type": "application/json" },
      body: Buffer.from('{"id":7}').toString("base64"),
    })
    const said = await core.secrets.fetch("https://api.acme.com/deploys", {
      method: "POST",
      headers: { Authorization: "Bearer {{ACME_TOKEN}}" },
      body: new URLSearchParams({ ref: "main" }),
    })
    expect(said.status).toBe(201)
    expect(await said.json()).toEqual({ id: 7 })
    expect(calls()).toEqual([
      {
        tool: "core.secret_fetch",
        args: {
          method: "POST",
          url: "https://api.acme.com/deploys",
          headers: {
            authorization: "Bearer {{ACME_TOKEN}}",
            "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
          },
          body: Buffer.from("ref=main").toString("base64"),
        },
      },
    ])
  })

  it("sends a notice as it is written", async () => {
    await core.notify({ title: "Review done", level: "success", href: "/runs/r1" })
    expect(calls()).toEqual([
      { tool: "core.notify", args: { title: "Review done", level: "success", href: "/runs/r1" } },
    ])
  })

  it("records an event of mine by its name, with its fields", async () => {
    await core.recordEvent("build_finished", { branch: "main" })
    await core.recordEvent("nightly_done")
    expect(calls()).toEqual([
      { tool: "core.record_event", args: { name: "build_finished", inputs: { branch: "main" } } },
      { tool: "core.record_event", args: { name: "nightly_done", inputs: {} } },
    ])
  })

  it("launches an action by reference, its targets as references", async () => {
    answering({ id: "child" })
    const run = await core.actions.launch(
      { kind: "agent", name: "review", inputs: { depth: 1 } },
      {
        targets: [core.target as NonNullable<typeof core.target>, "team/web!7"],
        inputs: { tone: "kind" },
      },
    )
    expect(run).toEqual({ id: "child" })
    expect(calls()).toEqual([
      {
        tool: "core.launch",
        args: {
          action: { kind: "agent", name: "review" },
          targets: ["team/api!42", "team/web!7"],
          inputs: { depth: 1, tone: "kind" },
        },
      },
    ])
  })

  it("lists the actions", async () => {
    answering([])
    expect(await core.actions.list()).toEqual([])
    expect(calls()).toEqual([{ tool: "core.actions", args: {} }])
  })

  it("waits for a run with one held call, not a poll", async () => {
    const ended = {
      id: "child",
      status: "succeeded",
      outputs: {},
      error: null,
      href: "/runs/child",
    }
    respond = () => ({ delay: 300, text: JSON.stringify({ ok: true, value: ended }) })
    expect(await core.runs.wait("child", { timeout: 300 })).toEqual(ended)
    expect(await core.runs.wait("child")).toEqual(ended)
    expect(calls()).toEqual([
      { tool: "core.run_wait", args: { id: "child", timeout: 300 } },
      { tool: "core.run_wait", args: { id: "child", timeout: 600 } },
    ])
  })

  it("refuses a wait whose timeout is not a number of seconds", async () => {
    await expect(core.runs.wait("child", { timeout: 0 })).rejects.toThrow("runs.wait: timeout")
    await expect(core.runs.wait("child", { timeout: Number.NaN })).rejects.toThrow("runs.wait")
    // One wait holds ten minutes at most: a longer one waits again.
    await expect(core.runs.wait("child", { timeout: 1800 })).rejects.toThrow(
      "runs.wait: timeout is 1 to 600 seconds.",
    )
    await expect(core.scripts.run("other", {}, { timeout: 601 })).rejects.toThrow(
      "scripts.run: timeout is 1 to 600 seconds.",
    )
    expect(received).toHaveLength(0)
  })

  it("runs another script: a launch, then its end, then its outputs", async () => {
    respond = (body) => {
      const { tool } = JSON.parse(body) as { tool: string }
      const value =
        tool === "core.launch"
          ? { id: "child", status: "running" }
          : {
              id: "child",
              status: "succeeded",
              outputs: { count: 3 },
              error: null,
              href: "/runs/child",
            }
      return { text: JSON.stringify({ ok: true, value }) }
    }
    const outputs = await core.scripts.run<{ count: number }>(
      "count-todos",
      { pattern: "FIXME" },
      { targets: ["team/api!42"], timeout: 60 },
    )
    expect(outputs).toEqual({ count: 3 })
    expect(calls()).toEqual([
      {
        tool: "core.launch",
        args: { script: "count-todos", targets: ["team/api!42"], inputs: { pattern: "FIXME" } },
      },
      { tool: "core.run_wait", args: { id: "child", timeout: 60 } },
    ])
  })

  it("rejects a script run that did not succeed, with why", async () => {
    respond = (body) => {
      const { tool } = JSON.parse(body) as { tool: string }
      const value =
        tool === "core.launch"
          ? { id: "child", status: "running" }
          : { id: "child", status: "failed", outputs: {}, error: "It threw.", href: "/runs/child" }
      return { text: JSON.stringify({ ok: true, value }) }
    }
    await expect(core.scripts.run("broken")).rejects.toThrow("The script broken failed: It threw.")
  })

  it("reads the plugins' stores by whole names", async () => {
    answering(null)
    expect(await core.stores.get("gitlab.merge_request", "7")).toBeNull()
    await core.stores.list()
    await core.stores.rows({ kind: "gitlab.merge_request", where: { draft: false }, limit: 5 })
    await core.stores.count({ kind: "gitlab.merge_request", source: "gitlab.synced" })
    expect(await core.stores.refresh("gitlab.synced")).toBeUndefined()
    expect(calls()).toEqual([
      { tool: "core.store_get", args: { kind: "gitlab.merge_request", id: "7" } },
      { tool: "core.stores", args: {} },
      {
        tool: "core.store_rows",
        args: { kind: "gitlab.merge_request", where: { draft: false }, limit: 5 },
      },
      {
        tool: "core.store_count",
        args: { kind: "gitlab.merge_request", source: "gitlab.synced" },
      },
      { tool: "core.store_refresh", args: { source: "gitlab.synced" } },
    ])
  })

  it("reads targets by query, by reference and by target", async () => {
    answering(null)
    await core.targets.list({ kind: "gitlab.merge_request", view: "mine", limit: 5 })
    await core.targets.get("team/api!42")
    await core.targets.get(core.target as NonNullable<typeof core.target>)
    await core.targets.kinds()
    expect(calls()).toEqual([
      { tool: "core.targets", args: { kind: "gitlab.merge_request", view: "mine", limit: 5 } },
      { tool: "core.target", args: { reference: "team/api!42" } },
      {
        tool: "core.target",
        args: { reference: "team/api!42", kind: "gitlab.merge_request", id: "42" },
      },
      { tool: "core.kinds", args: {} },
    ])
  })

  it("keeps state: a missing key is undefined, undefined is kept as null", async () => {
    answering(null)
    expect(await core.state.get("seen")).toBeUndefined()
    answering({ value: ["a"] })
    expect(await core.state.get("seen")).toEqual(["a"])
    answering(null)
    await core.state.set("seen", undefined)
    await core.state.delete("seen")
    expect(calls()).toEqual([
      { tool: "core.state_get", args: { key: "seen" } },
      { tool: "core.state_get", args: { key: "seen" } },
      { tool: "core.state_set", args: { key: "seen", value: null } },
      { tool: "core.state_delete", args: { key: "seen" } },
    ])
  })

  it("asks Claude with one held call, its options as given", async () => {
    respond = () => ({ delay: 200, text: JSON.stringify({ ok: true, value: "A title" }) })
    expect(await core.ask("Give a title", { model: "haiku" })).toBe("A title")
    answering(["a", "b"])
    const schema = { type: "array", items: { type: "string" } }
    expect(
      await core.ask<Array<string>>("Tag this", { schema, effort: "low", timeout: 30 }),
    ).toEqual(["a", "b"])
    expect(calls()).toEqual([
      { tool: "core.ask", args: { prompt: "Give a title", timeout: 120, model: "haiku" } },
      { tool: "core.ask", args: { prompt: "Tag this", timeout: 30, effort: "low", schema } },
    ])
  })

  it("refuses an empty question and a timeout out of range, before any call", async () => {
    await expect(core.ask("  ")).rejects.toThrow("ask needs a question")
    await expect(core.ask("Hi", { timeout: 4 })).rejects.toThrow(
      "ask: timeout is 5 to 900 seconds.",
    )
    await expect(core.ask("Hi", { timeout: 901 })).rejects.toThrow(
      "ask: timeout is 5 to 900 seconds.",
    )
    expect(received).toHaveLength(0)
  })

  it("runs a command of $ in the run's checkout, each value one argument", async () => {
    const node = process.execPath
    const printed =
      await core.$`${node} -e ${"console.log(JSON.stringify([process.cwd(), process.argv.slice(1)]))"} ${"a b; echo no"}`.quiet()
    const [where, args] = JSON.parse(printed) as [string, Array<string>]
    expect(where.endsWith(checkout.split("/").at(-1) ?? "")).toBe(true)
    expect(args).toEqual(["a b; echo no"])
    expect(received).toHaveLength(0)
  })

  it("rejects a command that fails with a CommandError, unless nothrow", async () => {
    const node = process.execPath
    const failing = core.$`${node} -e ${"process.stderr.write('boom\\n'); process.exit(3)"}`.quiet()
    const error = await Promise.resolve(failing).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(core.CommandError)
    expect((error as InstanceType<typeof core.CommandError>).code).toBe(3)
    expect((error as Error).message).toContain("ended with code 3: boom")
    const ended = await failing.nothrow()
    expect(ended).toEqual({ stdout: "", stderr: "boom\n", code: 3 })
  })

  it("reads a command's output as lines and as JSON, and gives it input", async () => {
    const node = process.execPath
    const lines = await core.$`${node} -e ${"console.log('a\\n\\nb')"}`.quiet().lines()
    expect(lines).toEqual(["a", "b"])
    const json = await core.$({
      input: '{"n":1}',
      quiet: true,
    })`${node} -e ${"process.stdin.pipe(process.stdout)"}`.json()
    expect(json).toEqual({ n: 1 })
  })

  it("refuses a $ with no command", () => {
    expect(() => core.$`  `).toThrow("$ needs a command")
  })
})
