import { assert, describe, it } from "@effect/vitest"
import {
  commandInputOf,
  commandMessageOf,
  commandOutputOf,
  type RanCommand,
  ranCommandOf,
} from "./Command.ts"

const ran = (over: Partial<RanCommand> = {}): RanCommand => ({
  command: "pnpm test",
  stdout: "ok\n",
  stderr: "",
  end: { _tag: "Exited", code: 0 },
  ...over,
})

describe("commandMessageOf", () => {
  it("writes Claude Code's format for a `!` command, how it ended last", () => {
    assert.strictEqual(
      commandMessageOf(ran()),
      "<bash-input>pnpm test</bash-input>\n<bash-stdout>ok\n</bash-stdout><bash-stderr>Exit code 0</bash-stderr>",
    )
    assert.strictEqual(
      commandMessageOf(ran({ stdout: "", stderr: "boom", end: { _tag: "Exited", code: 2 } })),
      "<bash-input>pnpm test</bash-input>\n<bash-stdout></bash-stdout><bash-stderr>boom\nExit code 2</bash-stderr>",
    )
  })
})

describe("a command that ran while Claude worked", () => {
  it("says so on the line before its end, which Claude reads too", () => {
    assert.strictEqual(
      commandMessageOf(ran({ overlapped: true })),
      "<bash-input>pnpm test</bash-input>\n<bash-stdout>ok\n</bash-stdout><bash-stderr>[Claude was working in this session while it ran]\nExit code 0</bash-stderr>",
    )
  })

  it("leaves a plain stderr alone, and the line is no part of what it printed", () => {
    const back = ranCommandOf(commandMessageOf(ran({ stderr: "boom", overlapped: true })))
    assert.strictEqual(back?.stderr, "boom")
    assert.isTrue(back?.overlapped)
    assert.notProperty(ranCommandOf(commandMessageOf(ran())) ?? {}, "overlapped")
  })
})

describe("ranCommandOf", () => {
  it("reads back what commandMessageOf wrote, for every end", () => {
    for (const one of [
      ran(),
      ran({ stderr: "warning\nmore", end: { _tag: "Exited", code: 1 } }),
      ran({ stdout: "", end: { _tag: "Stopped" } }),
      ran({ stderr: "half", end: { _tag: "TimedOut", minutes: 10 } }),
      ran({ stdout: "", stderr: "spawn zsh ENOENT", end: { _tag: "NotStarted" } }),
      ran({ stdout: "", stderr: "", end: null }),
      ran({ overlapped: true }),
      ran({ stderr: "warning", end: { _tag: "Exited", code: 1 }, overlapped: true }),
      ran({ stdout: "", end: { _tag: "Stopped" }, overlapped: true }),
      ran({ stdout: "", stderr: "", end: null, overlapped: true }),
      ran({ command: "echo '<b>'\ncat x", stdout: "a</bash-stdout><bash-stderr>b" }),
    ]) {
      assert.deepStrictEqual(ranCommandOf(commandMessageOf(one)), one)
    }
  })

  it("reads a terminal's `!` command, which does not say how it ended", () => {
    assert.deepStrictEqual(
      ranCommandOf(
        "<bash-input>ls</bash-input><bash-stdout>a\nb</bash-stdout><bash-stderr></bash-stderr>",
      ),
      { command: "ls", stdout: "a\nb", stderr: "", end: null },
    )
  })

  it("finds it after other words only when asked to", () => {
    const answer = `The tool use was rejected. Reason: I ran it myself.\n${commandMessageOf(ran())}`
    assert.isNull(ranCommandOf(answer))
    assert.deepStrictEqual(ranCommandOf(answer, { anywhere: true }), ran())
  })

  it("is null for anything else", () => {
    assert.isNull(ranCommandOf("hello"))
    assert.isNull(ranCommandOf("<bash-input>ls</bash-input>"))
    assert.isNull(ranCommandOf("<bash-input>ls</bash-input> and then <bash-stdout>x"))
  })
})

describe("the two messages of a terminal's `!` command", () => {
  it("reads the command, then the output", () => {
    assert.strictEqual(commandInputOf("<bash-input>git status</bash-input>"), "git status")
    assert.deepStrictEqual(
      commandOutputOf("<bash-stdout>clean</bash-stdout><bash-stderr>Exit code 0</bash-stderr>"),
      { stdout: "clean", stderr: "", end: { _tag: "Exited", code: 0 } },
    )
  })

  it("is null for anything else", () => {
    assert.isNull(commandInputOf("git status"))
    assert.isNull(commandInputOf(commandMessageOf(ran())))
    assert.isNull(commandOutputOf("<bash-stdout>clean</bash-stdout>"))
  })
})
