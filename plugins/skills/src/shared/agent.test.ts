import { agentIssues } from "@daive/plugin-agents/shared"
import { describe, expect, it } from "vitest"
import {
  agentNameOf,
  agentOfSkill,
  canBeAgent,
  inputNameOf,
  inputsOfArgumentHint,
  runsShell,
  type SkillForAgent,
  unaskedOf,
} from "./agent.ts"

const names = (hint: string | null) => inputsOfArgumentHint(hint).map((one) => one.name)

describe("inputsOfArgumentHint", () => {
  it("makes an input of each required argument, flags left out", () => {
    expect(names(null)).toEqual([])
    expect(names("  ")).toEqual([])
    expect(names("<AMP-1234>")).toEqual(["identifier"])
    expect(names("<squad(s)> <période>")).toEqual(["squad", "periode"])
    expect(names("<any id: signer, signature request…> [prod|staging|testing]")).toEqual(["any_id"])
    expect(names('<group/project> [--dry-run] [--globs "a/**,b/**"]')).toEqual(["group_project"])
  })

  it("takes the first optional argument alone when none is required", () => {
    expect(names("[pr-number] [priority] [assignee]")).toEqual(["pr_number"])
    expect(names("[window=1h]")).toEqual(["window"])
    expect(
      names("[--effort <low|medium|high>] [--model <opus|sonnet>] [target] [--dry-run]"),
    ).toEqual(["target"])
  })

  it("takes the alternative with the fewest arguments", () => {
    expect(names("<group/project>!<iid> | <merge-request-url>")).toEqual(["merge_request_url"])
    expect(names("<slack-thread-url> | <opsgenie-url> [slack-thread-url]")).toEqual([
      "slack_thread_url",
    ])
    expect(names("[--all] | <branch>")).toEqual(["branch"])
  })

  it("takes one arguments input for a hint without a group, keeping what was written", () => {
    expect(inputsOfArgumentHint("What would you like to learn about?")).toEqual([
      { name: "arguments", written: "What would you like to learn about?" },
    ])
  })

  it("gives valid names, each once", () => {
    expect(names("<project-dir> <2fa code> <link to add in the thread> <url> <url>")).toEqual([
      "project_dir",
      "arg_2fa_code",
      "link_to_add_in",
      "url",
      "url_2",
    ])
    expect(names("[…] [!!]")).toEqual([])
    expect(names("[--dry-run]")).toEqual([])
  })
})

describe("inputNameOf", () => {
  it("matches InputName", () => {
    expect(inputNameOf("pr-number")).toBe("pr_number")
    expect(inputNameOf("2fa")).toBe("arg_2fa")
    expect(inputNameOf("daive_run")).toBe("arg_daive_run")
    expect(inputNameOf("--")).toBe("arguments")
    expect(inputNameOf("a".repeat(50))).toHaveLength(40)
  })
})

describe("agentNameOf", () => {
  it("makes a name the Agent takes, once", () => {
    expect(agentNameOf("notion:search", new Set())).toBe("notion-search")
    expect(agentNameOf("Review_PR", new Set())).toBe("review-pr")
    expect(agentNameOf("review-pr", new Set(["review-pr", "review-pr-2"]))).toBe("review-pr-3")
    const long = `${"a".repeat(62)}-b`
    expect(agentNameOf(long, new Set([long.slice(0, 64)]))).toBe(`${"a".repeat(62)}-2`)
    expect(agentNameOf(":::", new Set())).toBe("skill")
  })
})

describe("what a skill runs unasked", () => {
  const body = "Today: !`git log --since=yesterday`\n\n```!\nnpm test\n```\n"
  it("lists its rules and its commands as written", () => {
    expect(unaskedOf(["Bash(git log *)", "Read"], body)).toEqual([
      "Bash(git log *)",
      "Read",
      "!`git log --since=yesterday`",
      "npm test",
    ])
    expect(unaskedOf([], "Nothing here.")).toEqual([])
  })

  it("reaches other systems with a shell rule or command", () => {
    expect(runsShell(["Bash(git log *)"], "")).toBe(true)
    expect(runsShell(["Read", "Grep"], "")).toBe(false)
    expect(runsShell([], "Run !`date`")).toBe(true)
    expect(runsShell([], "```!\nls\n```")).toBe(true)
  })
})

const skill = (summary: Partial<SkillForAgent["summary"]>, body = "Do it."): SkillForAgent => ({
  summary: {
    command: "review-pr",
    description: "Reviews a pull request.",
    arguments: [],
    argumentHint: null,
    model: null,
    effort: null,
    allowedTools: [],
    ...summary,
  },
  body,
})

describe("canBeAgent", () => {
  const review = {
    command: "review",
    invocation: "auto",
    blocked: false,
    shadowedBy: null,
  } as const

  it("takes a skill I run with /, that Claude Code loads", () => {
    expect(canBeAgent(review)).toBe(true)
    expect(canBeAgent({ ...review, invocation: "manual" })).toBe(true)
    expect(canBeAgent({ ...review, command: "tools:review" })).toBe(true)
    expect(canBeAgent({ ...review, invocation: "claudeOnly" })).toBe(false)
    expect(canBeAgent({ ...review, blocked: true })).toBe(false)
    expect(canBeAgent({ ...review, shadowedBy: "review" })).toBe(false)
  })

  it("leaves a command that is no single word, or reads as a placeholder", () => {
    for (const command of ["two words", "{{ x }}", "a{b", ""]) {
      expect(canBeAgent({ ...review, command })).toBe(false)
    }
  })
})

describe("agentOfSkill", () => {
  it("makes an agent that Agents reads without a problem", () => {
    for (const one of [
      skill({}),
      skill({ argumentHint: "<issue> [--deep]", effort: "high" }),
      skill({ arguments: ["daive_x", "Été", "1st", "a b"], allowedTools: ["Bash"] }),
      skill({ description: null }, "Explain $ARGUMENTS"),
      skill({ command: "tools:shorten" }),
    ]) {
      expect(agentIssues(agentOfSkill(one, new Set()))).toEqual([])
    }
  })

  it("runs the command with one placeholder, from the hint", () => {
    const agent = agentOfSkill(skill({ argumentHint: "[pr]" }), new Set())
    expect(agent).toEqual({
      version: 1,
      name: "review-pr",
      label: "/review-pr",
      description: "Reviews a pull request.",
      instructions: "/review-pr {{ pr }}",
      autonomy: "ask",
      inputs: [{ name: "pr", type: "string", label: { literal: "pr" }, required: true }],
      bindings: [],
    })
  })

  it("quotes two named arguments or more, with a help, from arguments first", () => {
    const agent = agentOfSkill(
      skill({ command: "deploy", arguments: ["env", "version"], argumentHint: "<x>" }),
      new Set(["deploy"]),
    )
    expect(agent.name).toBe("deploy-2")
    expect(agent.instructions).toBe('/deploy "{{ env }}" "{{ version }}"')
    expect(agent.inputs.map((one) => [one.name, one.help])).toEqual([
      ["env", { key: "skills.agent.quotedHelp" }],
      ["version", { key: "skills.agent.quotedHelp" }],
    ])
  })

  it("takes the whole line when the body reads $ARGUMENTS, and none otherwise", () => {
    const whole = agentOfSkill(skill({}, "Explain $ARGUMENTS simply."), new Set())
    expect(whole.instructions).toBe("/review-pr {{ arguments }}")
    expect(whole.inputs).toEqual([
      {
        name: "arguments",
        type: "text",
        label: { literal: "$ARGUMENTS" },
        required: false,
        multiline: true,
      },
    ])
    expect(agentOfSkill(skill({}), new Set()).instructions).toBe("/review-pr")
  })

  it("keeps the model and a known effort, not inherit, and says external for a shell", () => {
    const agent = agentOfSkill(
      skill({ model: "opus", effort: "high", allowedTools: ["Bash(npm test)"] }),
      new Set(),
    )
    expect([agent.model, agent.effort, agent.effects]).toEqual(["opus", "high", "external"])
    const plain = agentOfSkill(skill({ model: "inherit", effort: "huge" }), new Set())
    expect(["model" in plain, "effort" in plain, "effects" in plain]).toEqual([false, false, false])
  })
})
