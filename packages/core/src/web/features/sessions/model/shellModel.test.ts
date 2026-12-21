import { isCommandCaveat } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { composerCommandOf, endLookOf, runnableOf } from "./shellModel.ts"

describe("the composer's `!`", () => {
  it("runs what follows it, as in Claude Code", () => {
    expect(composerCommandOf("! pnpm test")).toBe("pnpm test")
    expect(composerCommandOf("!git status ")).toBe("git status")
    expect(composerCommandOf("!")).toBe("")
  })

  it("leaves any other message to Claude", () => {
    expect(composerCommandOf("run ! this")).toBeNull()
    expect(composerCommandOf(" ! ls")).toBeNull()
  })
})

describe("what a block of Claude's runs", () => {
  it("runs a shell block as it is written", () => {
    expect(runnableOf("bash", "gh auth login\n")).toBe("gh auth login")
    expect(runnableOf("sh", "cd api\npnpm install")).toBe("cd api\npnpm install")
    expect(runnableOf("ZSH", "ls")).toBe("ls")
  })

  it("leaves out the prompts written before each line", () => {
    expect(runnableOf("bash", "$ pnpm install\n$ pnpm test")).toBe("pnpm install\npnpm test")
    expect(runnableOf("bash", "! gcloud auth login")).toBe("gcloud auth login")
    // A prompt on some lines only is part of the script.
    expect(runnableOf("sh", "echo hi\n$ ls")).toBe("echo hi\n$ ls")
  })

  it("runs a terminal session's commands, not its output", () => {
    expect(runnableOf("console", "$ node -v\nv22.22.0\n$ pnpm -v\n11.9.0")).toBe("node -v\npnpm -v")
    expect(runnableOf("console", "v22.22.0")).toBeNull()
  })

  it("runs nothing else", () => {
    expect(runnableOf("ts", "console.log(1)")).toBeNull()
    expect(runnableOf(undefined, "ls")).toBeNull()
    expect(runnableOf("bash", "\n\n")).toBeNull()
  })
})

describe("how a command I ran ended", () => {
  it("reads by its words, its tone besides", () => {
    expect(endLookOf({ _tag: "Exited", code: 0 })).toEqual({
      tone: "success",
      key: "shellSucceeded",
    })
    expect(endLookOf({ _tag: "Exited", code: 2 })).toEqual({
      tone: "danger",
      key: "shellFailed",
      code: 2,
    })
    expect(endLookOf({ _tag: "Stopped" })?.key).toBe("shellStopped")
    expect(endLookOf({ _tag: "TimedOut", minutes: 10 })).toEqual({
      tone: "warning",
      key: "shellTimedOut",
      minutes: 10,
    })
    expect(endLookOf({ _tag: "NotStarted" })?.tone).toBe("danger")
    expect(endLookOf(null)).toBeNull()
  })
})

describe("Claude Code's note before a `!` command", () => {
  it("is for Claude only", () => {
    expect(isCommandCaveat("<local-command-caveat>The command below…</local-command-caveat>")).toBe(
      true,
    )
    expect(isCommandCaveat("<bash-input>ls</bash-input>")).toBe(false)
  })
})
