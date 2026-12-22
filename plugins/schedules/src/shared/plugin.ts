import { Value } from "@daive/sdk/contracts"
import { definePlugin, tool } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { ScheduleRpcs } from "./rpcs.ts"

/** What `propose_schedule` is called with: a schedule, written as a person would say it. */
export const ProposeScheduleInput = Schema.Struct({
  label: Schema.String.annotate({ description: "A short name for the schedule." }),
  when: Schema.String.annotate({
    description:
      "When it runs, as a sentence: “every weekday at 9”, “every 15 minutes”, “every monday and thursday at 14:00”, “every month on the 1st at 9”, or “tomorrow at 14:00” for a single time.",
  }),
  action: Schema.optionalKey(
    Schema.String.annotate({
      description:
        "What it runs: the name or the label of an agent or a script of this project. Leave it out to open a new session with `message`.",
    }),
  ),
  message: Schema.optionalKey(
    Schema.String.annotate({
      description: "For a new session: the whole task it is given, as the person would write it.",
    }),
  ),
  inputs: Schema.optionalKey(
    Schema.Record(Schema.String, Value).annotate({
      description: "The inputs of the agent or script it runs, by name.",
    }),
  ),
  workspace: Schema.optionalKey(
    Schema.String.annotate({ description: "The name of the workspace it runs in." }),
  ),
})
export type ProposeScheduleInput = typeof ProposeScheduleInput.Type

/**
 * The schedules plugin, declared once: its RPCs and its tools, which every side and the tests take
 * by reference. `propose_schedule` is offered to every session of mine; the three others, which
 * only read, to the author of a draft alone. It declares no events, store, notices nor settings: what it keeps are files
 * and the core's rules.
 */
export const SchedulesPlugin = definePlugin("schedules", {
  rpcs: ScheduleRpcs,
  tools: {
    propose_schedule: tool({
      description:
        "Proposes a schedule to the person: something that runs at a time (every weekday at 9, every 15 minutes, tomorrow at 14:00). It creates nothing; the person sees it as a card, with its next times and what it would have done last week, and creates it or opens it. Name what runs (`action`: an agent or a script of this project) or give the task of a new session (`message`).",
      parameters: ProposeScheduleInput,
    }),
    find_actions: tool({
      description:
        "Lists what a schedule may run in this project: agents, scripts, workflows. For each, its `action` (what to write in the file), its label, its description and its inputs.",
      parameters: Schema.Struct({
        query: Schema.optionalKey(
          Schema.String.annotate({ description: "Words of its name, label or description." }),
        ),
      }),
    }),
    find_workspaces: tool({
      description:
        "Lists the workspaces of this Daive, each as a schedule names it: write one as it is in `workspace`.",
      parameters: Schema.Struct({}),
    }),
    check_schedule: tool({
      description:
        "Checks the draft you write: whether it reads as a schedule, the problems Daive sees, its moment in words and its next times. No problem means that the person can create it.",
      parameters: Schema.Struct({}),
    }),
  },
})
