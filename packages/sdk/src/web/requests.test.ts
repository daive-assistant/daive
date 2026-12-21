import { describe, expect, it } from "vitest"
import { PermissionRequest } from "../contracts/index.ts"
import * as web from "./index.ts"
import { askOf } from "./requests.ts"

const request = (
  tool: string,
  input: unknown,
  extra: Partial<Pick<PermissionRequest, "preview" | "secret">> = {},
) =>
  new PermissionRequest({
    id: "p1",
    tool,
    input,
    title: null,
    reason: null,
    preview: null,
    ...extra,
  })

const thirtyLines = Array.from({ length: 30 }, (_, index) => `echo ${index}`).join("\n")

describe("askOf", () => {
  it.each([
    ["a one-line Bash", request("Bash", { command: "pnpm test --filter api" }), "simple"],
    ["a one-line PowerShell", request("PowerShell", { command: "Get-ChildItem" }), "simple"],
    ["a Read", request("Read", { file_path: "/work/api/src/index.ts" }), "simple"],
    ["a Grep", request("Grep", { pattern: "TODO" }), "simple"],
    ["a WebFetch", request("WebFetch", { url: "https://example.com", prompt: "x" }), "simple"],
    ["a three-line Bash", request("Bash", { command: "a\nb\nc" }), "simple"],
    ["a Bash of 30 lines", request("Bash", { command: thirtyLines }), "read"],
    ["a four-line Bash", request("Bash", { command: "a\nb\nc\nd" }), "read"],
    ["a Bash longer than 160 characters", request("Bash", { command: "x".repeat(161) }), "read"],
    ["a Bash without a command", request("Bash", {}), "read"],
    ["an Edit", request("Edit", { file_path: "a.ts", old_string: "a", new_string: "b" }), "read"],
    ["a Write", request("Write", { file_path: "a.ts", content: "x" }), "read"],
    ["a MultiEdit", request("MultiEdit", { file_path: "a.ts", edits: [] }), "read"],
    ["a NotebookEdit", request("NotebookEdit", { notebook_path: "a.ipynb" }), "read"],
    ["a tool of an MCP server", request("mcp__linear__save_issue", { title: "x" }), "read"],
    ["a tool nobody knows", request("Frobnicate", { command: "ls" }), "read"],
    ["a question", request("AskUserQuestion", { questions: [] }), "read"],
    ["a plan", request("ExitPlanMode", { plan: "Do it" }), "read"],
    [
      "a secret",
      request("Bash", { command: "ls" }, { secret: { owner: "gitlab", name: "token" } }),
      "read",
    ],
    [
      "a write with its preview",
      request(
        "Bash",
        { command: "ls" },
        {
          preview: {
            operation: "post_comment",
            label: { literal: "Post a comment" },
            target: null,
            text: "Looks good",
            facts: [],
          },
        },
      ),
      "read",
    ],
  ] as const)("%s is %s", (_, asked, expected) => {
    expect(askOf(asked)).toBe(expected)
  })

  it("is exported by the web entry", () => {
    expect(web.askOf).toBe(askOf)
  })
})
