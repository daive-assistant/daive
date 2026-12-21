import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { ME_GRANT } from "../launch/Grant.ts"
import { literal } from "../values/Text.ts"
import {
  PermissionRequest,
  requestKindOf,
  resultJsonSchemaOf,
  SESSION_DEFAULTS,
  Session,
  SessionSummary,
  sessionSummaryOf,
} from "./Session.ts"

describe("resultJsonSchemaOf", () => {
  it("asks for the verdict", () => {
    assert.deepStrictEqual(resultJsonSchemaOf({ verdict: true, outputs: [] }), {
      type: "object",
      properties: {
        verdict: {
          type: "string",
          enum: ["ok", "blocked", "failed"],
          description: "ok: done; blocked: needs the person; failed: could not do it.",
        },
        summary: {
          type: "string",
          maxLength: 1000,
          description: "What was done, in one or two sentences.",
        },
        url: {
          anyOf: [{ type: "string", format: "uri", maxLength: 2000 }, { type: "null" }],
          description: "The http(s) link of what was produced, or null.",
        },
      },
      required: ["verdict", "summary", "url"],
      additionalProperties: false,
    })
  })

  it("puts custom outputs under data, the optional ones nullable", () => {
    const schema = resultJsonSchemaOf({
      verdict: false,
      outputs: [
        {
          name: "risk",
          type: { choice: ["low", "high"] },
          label: literal("Risk"),
          description: "How risky.",
        },
        {
          name: "files",
          type: { list: "path" },
          label: literal("Files"),
          description: "Files touched.",
          required: false,
        },
      ],
    })
    assert.deepStrictEqual(schema, {
      type: "object",
      properties: {
        data: {
          type: "object",
          properties: {
            risk: { type: "string", enum: ["low", "high"], description: "How risky." },
            files: {
              anyOf: [{ type: "array", items: { type: "string" } }, { type: "null" }],
              description: "Files touched.",
            },
          },
          required: ["risk"],
          additionalProperties: false,
        },
      },
      required: ["data"],
      additionalProperties: false,
    })
  })

  it("describes targets as references", () => {
    const schema = resultJsonSchemaOf({
      verdict: false,
      outputs: [
        {
          name: "mr",
          type: { target: "forge.merge_request" },
          label: literal("MR"),
          description: "The merge request opened.",
        },
      ],
    }) as { properties: { data: { properties: { mr: { type: string } } } } }
    assert.strictEqual(schema.properties.data.properties.mr.type, "string")
  })

  it("does not require data beside a verdict: a blocked answer has none to give", () => {
    const schema = resultJsonSchemaOf({
      verdict: true,
      outputs: [
        { name: "text", type: "markdown", label: literal("Text"), description: "The report." },
      ],
    }) as {
      required: ReadonlyArray<string>
      properties: { data: { required: ReadonlyArray<string> } }
    }
    assert.deepStrictEqual(schema.required, ["verdict", "summary", "url"])
    assert.deepStrictEqual(schema.properties.data.required, ["text"])
  })
})

describe("sessionSummaryOf", () => {
  const sessionWith = (pause?: Session["pause"]) =>
    new Session({
      ...SESSION_DEFAULTS,
      id: "s1",
      title: "Fix the pipeline",
      cwd: "/w/api",
      status: "running",
      model: null,
      permissionMode: "default",
      origin: null,
      createdAt: 0,
      updatedAt: 0,
      started: true,
      live: true,
      pending: [],
      costUsd: 0,
      grant: ME_GRANT,
      ...(pause === undefined ? {} : { pause }),
    })

  it("carries its context and whether it read outside, which a plugin's view of it reads", () => {
    const context = {
      model: "sonnet",
      inputTokens: 10,
      cacheReadTokens: 20,
      cacheCreationTokens: 30,
      outputTokens: 5,
      windowTokens: 200_000,
    }
    const summary = sessionSummaryOf(new Session({ ...sessionWith(), context, readOutside: true }))
    assert.deepStrictEqual(summary.context, context)
    assert.isTrue(summary.readOutside)
    // It is the wire's own shape: what the row decodes to is what a plugin reads.
    const decoded = Schema.decodeUnknownSync(SessionSummary)(
      JSON.parse(JSON.stringify(summary)) as unknown,
    )
    assert.deepStrictEqual(decoded.context, context)
    assert.isTrue(decoded.readOutside)
    const fresh = sessionSummaryOf(sessionWith())
    assert.isNull(fresh.context)
    assert.isFalse(fresh.readOutside)
  })

  it("carries the pause of a turn that waits for the limit to reset", () => {
    const pause = { window: "session", model: null, since: 1, until: 2, refusals: 0 } as const
    assert.deepStrictEqual(sessionSummaryOf(sessionWith(pause)).pause, pause)
  })

  it("has no pause when the session has none", () => {
    assert.isFalse("pause" in sessionSummaryOf(sessionWith()))
  })

  it("tells a write that waits for my yes from a permission, and nothing of it", () => {
    const request = (preview: PermissionRequest["preview"]) =>
      new PermissionRequest({
        id: "t1",
        tool: "mcp__daive__post",
        input: { body: "LGTM" },
        title: null,
        reason: null,
        preview,
      })
    const waiting = (one: PermissionRequest) =>
      sessionSummaryOf(new Session({ ...sessionWith(), status: "waiting", pending: [one] }))
    const preview = {
      operation: "test.post_note",
      label: literal("Post a note"),
      target: null,
      text: "LGTM",
      facts: [],
    }
    const write = waiting(request(preview))
    assert.isTrue(write.confirm)
    assert.deepStrictEqual(write.waitingFor, { _tag: "permission", tool: "mcp__daive__post" })
    assert.isFalse("pending" in write)
    assert.isFalse("confirm" in waiting(request(null)))
  })
})

describe("requestKindOf", () => {
  const preview = {
    operation: "test.post_note",
    label: literal("Post a note"),
    target: null,
    text: "LGTM",
    facts: [],
  }

  it("draws a question, a plan, a secret, a confirmed call and a permission apart", () => {
    assert.strictEqual(requestKindOf({ tool: "AskUserQuestion", preview: null }), "question")
    assert.strictEqual(requestKindOf({ tool: "ExitPlanMode", preview: null }), "plan")
    assert.strictEqual(requestKindOf({ tool: "Bash", preview: null }), "permission")
    assert.strictEqual(requestKindOf({ tool: "mcp__daive__post", preview }), "confirm")
    assert.strictEqual(
      requestKindOf({
        tool: "mcp__daive__core_ask_secret",
        preview,
        secret: { owner: "acme", name: "token" },
      }),
      "secret",
    )
  })
})
