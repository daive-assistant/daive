import {
  type Grant,
  type LaunchedBy,
  ME_GRANT,
  NARROWEST,
  ROOT,
  type Run,
  type Text,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { describe, expect, it } from "vitest"
import { RunsWebMessages } from "../messages.ts"
import {
  type AnswersRef,
  answersHrefOf,
  answersOf,
  answersParamOf,
  boundsOf,
  cutAround,
  isDryRun,
  refShownOf,
} from "./answers.ts"

const catalogs = new CatalogRegistry()
catalogs.register(RunsWebMessages)
const say = (text: Text) => catalogs.render(text, "en")

const RULE_ALONE: Grant = { ...ROOT, behind: "rule", maxMode: "default", gesture: false }
const NOBODY: Grant = { ...ROOT, behind: "nobody", maxMode: "default", gesture: false }

const run = (
  launchedBy: LaunchedBy,
  over: Partial<Pick<Run, "grant" | "parent">> = {},
): Pick<Run, "grant" | "parent" | "launchedBy"> => ({
  grant: ME_GRANT,
  parent: null,
  launchedBy,
  ...over,
})

/** The sentence of a run, with what it names drawn as `[name]`, as the line draws a link. */
const sentenceOf = (of: Pick<Run, "grant" | "parent" | "launchedBy">, name = "") => {
  const answers = answersOf(of)
  const param = answersParamOf(answers.key)
  return say(
    RunsWebMessages.text(
      `answers.${answers.key}` as "answers.me",
      ...((param === null ? [] : [{ [param]: name }]) as []),
    ),
  )
}

describe("who answers for a run", () => {
  it("me: I started it from the launch dialog", () => {
    const answers = answersOf(run({ _tag: "Me" }))
    expect(answers).toEqual({ key: "me", icon: "me", ref: null })
    expect(sentenceOf(run({ _tag: "Me" }))).toBe(
      "I started it. Daive writes nothing outside for it without my yes.",
    )
  })

  it("a rule that started it alone, named as it was when it fired", () => {
    const by: LaunchedBy = {
      _tag: "Rule",
      rule: "core/fix-ci",
      event: "e-1",
      depth: 1,
      name: "Fix red pipelines",
    }
    const answers = answersOf(run(by, { grant: RULE_ALONE }))
    expect(answers).toEqual({
      key: "ruleAlone",
      icon: "rule",
      ref: { _tag: "Rule", rule: "core/fix-ci", name: "Fix red pipelines" },
    })
    expect(sentenceOf(run(by, { grant: RULE_ALONE }), "Fix red pipelines")).toBe(
      "“Fix red pipelines” started it alone, as I allowed. Daive writes nothing outside for it without my yes.",
    )
    expect(answersHrefOf(answers.ref as AnswersRef)).toBe("/automations?rule=core%2Ffix-ci")
  })

  it("a rule with no name kept is named by its id, without core/ for a rule of mine", () => {
    const mine = answersOf(run({ _tag: "Rule", rule: "core/fix-ci", event: "e", depth: 1 }))
    expect(mine.ref).toEqual({ _tag: "Rule", rule: "core/fix-ci", name: "fix-ci" })
    const plugin = answersOf(run({ _tag: "Rule", rule: "gitlab/ready", event: "e", depth: 1 }))
    expect(plugin.ref).toEqual({ _tag: "Rule", rule: "gitlab/ready", name: "gitlab/ready" })
  })

  it("a rule, after my go-ahead", () => {
    const by: LaunchedBy = {
      _tag: "Rule",
      rule: "core/fix-ci",
      event: "e-1",
      depth: 1,
      released: true,
      name: "Fix red pipelines",
    }
    expect(answersOf(run(by)).key).toBe("ruleReleased")
    expect(sentenceOf(run(by), "Fix red pipelines")).toBe(
      "“Fix red pipelines” started it, after my go-ahead. Daive writes nothing outside for it without my yes.",
    )
  })

  it("a plugin alone, named by the plugin of its trigger, never a link", () => {
    const of = run({ _tag: "Trigger", trigger: "gitlab/pipeline-watch" }, { grant: NOBODY })
    const answers = answersOf(of)
    expect(answers).toEqual({
      key: "plugin",
      icon: "plugin",
      ref: { _tag: "Plugin", plugin: "gitlab" },
    })
    expect(sentenceOf(of, "gitlab")).toBe(
      "The gitlab plugin started it by itself. Its sessions cannot write outside, and Daive writes nothing else for it without my yes.",
    )
    expect(answersHrefOf(answers.ref as AnswersRef)).toBeNull()
    expect(refShownOf(answers.ref as AnswersRef, { _tag: "Reading" }).link).toBe(false)
  })

  it("a plugin's run past its cap, after my go-ahead: I am behind it", () => {
    const released: Grant = { ...ROOT, behind: "me", maxMode: "auto", gesture: true }
    const of = run({ _tag: "Trigger", trigger: "gitlab/pipeline-watch" }, { grant: released })
    expect(answersOf(of)).toEqual({
      key: "pluginReleased",
      icon: "plugin",
      ref: { _tag: "Plugin", plugin: "gitlab" },
    })
    expect(sentenceOf(of, "gitlab")).toBe(
      "The gitlab plugin started it, after my go-ahead. Daive writes nothing outside for it without my yes.",
    )
    expect(boundsOf(released, (mode) => ({ literal: mode }))).not.toContainEqual(
      RunsWebMessages.text("bounds.refused"),
    )
  })

  it("a step names its parent", () => {
    const of = run({ _tag: "Run", run: "r-1", step: "agent#1" }, { parent: "r-1" })
    const answers = answersOf(of)
    expect(answers).toEqual({ key: "step", icon: "step", ref: { _tag: "Run", run: "r-1" } })
    expect(sentenceOf(of, "Fix the CI")).toBe("A step of “Fix the CI”. It may do no more than it.")
    expect(answersHrefOf(answers.ref as AnswersRef)).toBe("/runs/r-1")
  })

  it("Claude, from a session, with my yes", () => {
    const of = run({ _tag: "Session", session: "s-1", toolUse: "t-1", by: "claude" })
    const answers = answersOf(of)
    expect(answers).toEqual({
      key: "claude",
      icon: "claude",
      ref: { _tag: "Session", session: "s-1" },
    })
    expect(sentenceOf(of, "Fix the login")).toBe(
      "Claude started it from “Fix the login”, with my yes. It may do no more than that session.",
    )
    expect(answersHrefOf(answers.ref as AnswersRef)).toBe("/sessions/s-1")
  })

  it("a tool I gave Claude, from a session: no card asked me", () => {
    const of = run({
      _tag: "Session",
      session: "s-1",
      toolUse: "t-1",
      by: "claude",
      tool: "mcp-tools.disk_usage",
    })
    expect(answersOf(of).key).toBe("tool")
    expect(sentenceOf(of, "Fix the login")).toBe(
      "Claude started it from “Fix the login”, with a tool I gave it. It may do no more than that session.",
    )
  })

  it("me, from a session", () => {
    const of = run({ _tag: "Session", session: "s-1", toolUse: null, by: "me" })
    expect(answersOf(of)).toEqual({
      key: "meFrom",
      icon: "me",
      ref: { _tag: "Session", session: "s-1" },
    })
    expect(sentenceOf(of, "Fix the login")).toBe(
      "I started it from “Fix the login”. Daive writes nothing outside for it without my yes.",
    )
  })

  it("a grant that could not be read says so before anything else, even for a step", () => {
    for (const of of [
      run({ _tag: "Me" }, { grant: NARROWEST }),
      run({ _tag: "Run", run: "r-1", step: "a#1" }, { grant: NARROWEST, parent: "r-1" }),
    ]) {
      expect(answersOf(of)).toEqual({ key: "unreadable", icon: "unreadable", ref: null })
      expect(sentenceOf(of)).toBe("Daive cannot read what this run was allowed. It may only read.")
    }
    // Narrow, but not closed by a failed read: told as who started it.
    expect(answersOf(run({ _tag: "Me" }, { grant: { ...NARROWEST, shadow: false } })).key).toBe(
      "me",
    )
  })

  it("a rule, a parent or a session gone: its name and (no longer here), with no link", () => {
    const rule: AnswersRef = { _tag: "Rule", rule: "core/fix-ci", name: "Fix red pipelines" }
    const gone = refShownOf(rule, { _tag: "Gone" })
    expect(say(gone.text)).toBe("Fix red pipelines (no longer here)")
    expect(gone.link).toBe(false)
    const parent = refShownOf({ _tag: "Run", run: "r-1" }, { _tag: "Gone" })
    expect([say(parent.text), parent.link]).toEqual(["r-1 (no longer here)", false])
    const session = refShownOf({ _tag: "Session", session: "s-1" }, { _tag: "Gone" })
    expect([say(session.text), session.link]).toEqual(["s-1 (no longer here)", false])
  })

  it("names a parent or a session by its id while it is read and when the read failed", () => {
    const ref: AnswersRef = { _tag: "Run", run: "r-1" }
    expect(refShownOf(ref, { _tag: "Reading" })).toEqual({ text: { literal: "r-1" }, link: true })
    expect(refShownOf(ref, { _tag: "Failed" })).toEqual({ text: { literal: "r-1" }, link: true })
    expect(refShownOf(ref, { _tag: "Found", name: "Fix the CI" })).toEqual({
      text: { literal: "Fix the CI" },
      link: true,
    })
  })

  it("cuts a sentence around the one place of what it names", () => {
    expect(cutAround("“\u2063” started it.", "\u2063")).toEqual(["“", "” started it."])
    expect(cutAround("No mark.", "\u2063")).toBeNull()
    expect(cutAround("\u2063 and \u2063", "\u2063")).toBeNull()
  })
})

describe("what a run may do, unfolded", () => {
  const modeWord = (mode: string): Text => ({ literal: mode })
  const lines = (grant: Grant) => boundsOf(grant, modeWord).map(say)

  it("the widest mode of its sessions", () => {
    expect(lines(RULE_ALONE)[0]).toBe("Sessions open in “default” at most")
  })

  it("how many runs its tree may start, and how deep", () => {
    expect(lines(RULE_ALONE)[1]).toBe("Its tree may start 1,000 runs at most, 16 launches deep")
    expect(lines({ ...RULE_ALONE, starts: 1, depth: 1 })[1]).toBe(
      "Its tree may start 1 run at most, 1 launch deep",
    )
  })

  it("no other run when its depth or its starts are spent", () => {
    expect(lines({ ...RULE_ALONE, depth: 0 })[1]).toBe("It may start no other run")
    expect(lines({ ...RULE_ALONE, starts: 0 })[1]).toBe("It may start no other run")
  })

  it("its sessions may not write outside when nobody is behind it", () => {
    expect(lines(NOBODY)).toContain("Its sessions may not write outside")
    expect(lines(RULE_ALONE)).not.toContain("Its sessions may not write outside")
    expect(lines(ME_GRANT)).not.toContain("Its sessions may not write outside")
  })

  it("each write through Daive asks, whoever is behind it", () => {
    for (const grant of [ME_GRANT, RULE_ALONE, NOBODY, NARROWEST]) {
      expect(lines(grant).at(-1)).toBe(
        "Each write through Daive asks me, or was approved with its script's folder",
      )
    }
    expect(lines(ME_GRANT)).toEqual([
      "Sessions open in “auto” at most",
      "Its tree may start 1,000 runs at most, 16 launches deep",
      "Each write through Daive asks me, or was approved with its script's folder",
    ])
  })
})

describe("a dry run, as its page tells it", () => {
  it("a grant that asks for one", () => {
    expect(isDryRun({ ...ME_GRANT, shadow: true })).toBe(true)
    expect(isDryRun(ME_GRANT)).toBe(false)
  })

  it("not a grant that could not be read: its page says the unreadable sentence alone", () => {
    expect(NARROWEST.shadow).toBe(true)
    expect(isDryRun(NARROWEST)).toBe(false)
  })
})
