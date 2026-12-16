import { describe, expect, it } from "@effect/vitest"
import {
  cleanOutput,
  NOTHING_PRINTED,
  OUTPUT_CUT,
  type Printed,
  printedAfter,
  printedText,
  shellCallOf,
} from "../../../../src/server/sessions/domain/commandOutput.ts"

describe("the shell of a command I run", () => {
  it("is my zsh as a login and interactive shell, which reads ~/.zshrc", () => {
    expect(shellCallOf("/bin/zsh", "pnpm test")).toEqual({
      command: "/bin/zsh",
      args: ["-l", "-i", "-c", "pnpm test"],
    })
  })

  it("is my bash as a login shell, without a terminal to complain of", () => {
    expect(shellCallOf("/opt/homebrew/bin/bash", "ls")).toEqual({
      command: "/opt/homebrew/bin/bash",
      args: ["-l", "-c", "ls"],
    })
  })

  it("gives way to /bin/sh for a shell that does not speak POSIX", () => {
    expect(shellCallOf("/opt/homebrew/bin/fish", "ls")).toEqual({
      command: "/bin/sh",
      args: ["-l", "-c", "ls"],
    })
  })

  it("reads no profile without $SHELL (the sandbox, the tests)", () => {
    expect(shellCallOf(undefined, "ls")).toEqual({ command: "/bin/sh", args: ["-c", "ls"] })
    expect(shellCallOf("", "ls")).toEqual({ command: "/bin/sh", args: ["-c", "ls"] })
  })
})

describe("what a command printed", () => {
  it("loses its colors and keeps the last state of a redrawn line", () => {
    expect(cleanOutput("\u001b[32mok\u001b[0m\r\n")).toBe("ok\n")
    expect(cleanOutput("10%\r50%\r100%\rdone\nnext")).toBe("done\nnext")
    expect(cleanOutput("50%\r")).toBe("50%")
    expect(cleanOutput("\u001b]0;title\u0007plain")).toBe("plain")
  })

  it("is kept whole while it fits", () => {
    const printed = ["a", "b", "c"].reduce(
      (held: Printed, chunk) => printedAfter(held, chunk, 9),
      NOTHING_PRINTED,
    )
    expect(printedText(printed)).toBe("abc")
    expect(printed.cut).toBe(false)
  })

  it("keeps its start and its end, the middle marked as cut", () => {
    const printed = ["0123", "4567", "89ab", "cdef"].reduce(
      (held: Printed, chunk) => printedAfter(held, chunk, 9),
      NOTHING_PRINTED,
    )
    expect(printed).toEqual({ head: "012", tail: "abcdef", cut: true })
    expect(printedText(printed)).toBe(`012${OUTPUT_CUT}abcdef`)
  })

  it("cuts one chunk too long by itself", () => {
    const printed = printedAfter(NOTHING_PRINTED, "0123456789abcdef", 9)
    expect(printed).toEqual({ head: "012", tail: "abcdef", cut: true })
  })
})
