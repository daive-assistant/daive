import { describe, expect, it } from "vitest"
import { commandAllowed, ruleAllows } from "./rules.ts"

describe("a permission rule of allowed-tools", () => {
  it("allows a command by prefix, with or without its arguments", () => {
    expect(ruleAllows("Bash(git status *)", "Bash", "git status --short")).toBe(true)
    expect(ruleAllows("Bash(git status *)", "Bash", "git status")).toBe(true)
    expect(ruleAllows("Bash(git status *)", "Bash", "git statuses")).toBe(false)
    expect(ruleAllows("Bash(git add:*)", "Bash", "git add .")).toBe(true)
    expect(ruleAllows("Bash", "Bash", "rm -rf x")).toBe(true)
    expect(ruleAllows("Read", "Bash", "ls")).toBe(false)
  })

  it("asks every line of a command to be allowed, comments aside", () => {
    const rules = ["Bash(git status *)", "Bash(git diff *)"]
    expect(commandAllowed(rules, null, "# state\ngit status\ngit diff HEAD")).toBe(true)
    expect(commandAllowed(rules, null, "git status\nnpm test")).toBe(false)
    expect(commandAllowed(["PowerShell(Get-Date)"], "powershell", "Get-Date")).toBe(true)
  })
})
