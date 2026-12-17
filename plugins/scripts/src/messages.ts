import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * What scripts say, wherever it is said: the issues of a script (by field), what is wrong with what
 * a script returned, how a run of a script ended, the guards that keep a script from starting, the
 * refusals of `ScriptRpcs` and the starters' names. What a model reads is English in the code,
 * never here.
 */
export const ScriptMessages = defineMessages("scripts", {
  en: {
    kind: "Script",
    kindPlural: "Scripts",

    // Issues of a script, each with the field it is about (`at`).
    "issue.nameInvalid":
      "The name takes lower case letters, digits and dashes, and starts with a letter or a digit.",
    "issue.descriptionEmpty": "One sentence says what the script does.",
    "issue.outputFile": "A script does not give a file as an output: pick another type.",
    "issue.noProgram": (p: { file: string }) => `The file ${p.file} is missing.`,
    /** `reason`: a nested Text, or the parser's words as a literal. */
    "issue.fileUnreadable": (p: { reason: string }) => `script.json cannot be read: ${p.reason}`,
    "issue.fileMissing": "the file is missing.",
    "issue.fileNotObject": "it is not a JSON object.",
    "issue.fileNotScript": "it does not describe a script.",

    // What the script returned, read as its declared outputs.
    "output.missing": (p: { name: string }) => `The required output “${p.name}” is missing.`,
    /** `reason`: the issue of the value, a nested Text. */
    "output.invalid": (p: { name: string; reason: string }) =>
      `The output “${p.name}” is invalid: ${p.reason}`,
    /** A `{ target }` output whose text names no target Daive knows. */
    "output.unparsed": (p: { name: string }) =>
      `The output “${p.name}” names no target Daive knows.`,

    // How a run of a script ended.
    "end.exited": (p: { code: number }) => `The script ended with code ${p.code}.`,
    "end.killed": (p: { signal: string }) => `The script was stopped by the signal ${p.signal}.`,
    "end.timedOut": (p: { seconds: number }) =>
      `The script ran past its ${p.seconds} s limit: Daive stopped it.`,
    "end.spawnFailed": (p: { reason: string }) => `The script could not start: ${p.reason}`,
    "end.hasIssues": "This script has problems: fix them before launching it.",
    "end.resultTooLarge": (p: { bytes: number }, f: Formatters) =>
      `What the script returns is larger than ${f.bytes(p.bytes)}.`,
    "end.resultUnreadable": "What the script returns cannot be written as JSON.",
    /** `reason`: what the script threw, in its own words. */
    "end.threw": (p: { reason: string }) => `The script threw an error: ${p.reason}`,
    "end.noResult": "The script ended without giving its result.",

    // What keeps a script from starting.
    "guard.nobodyBehind":
      "A script starts only when I launched it, or when one of my automations did: this run was launched by a plugin.",
    /** `files`: the names of the files that changed, joined. */
    "guard.changed": (p: { name: string; files: string }) =>
      `The script ${p.name} changed since I last ran or saved it (${p.files}).`,
    "guard.changedRefused": "Not started: the script changed since I last ran or saved it.",
    "guard.launchesItself": "A script does not launch itself.",
    "guard.tooDeep": (p: { depth: number }) =>
      `Scripts launch one another ${p.depth} deep at most.`,

    // Refusals of ScriptRpcs.
    "refused.unknown": (p: { name: string }) => `The script ${p.name} does not exist.`,
    "refused.nameTaken": (p: { name: string }) => `A script is already called ${p.name}.`,
    "refused.changedOnDisk":
      "This script changed on disk since I started editing it: reload, or save anyway.",
    "refused.saveRefused": "The script is not saved: fix the problems shown.",
    "refused.writeFailed": (p: { reason: string }) =>
      `Daive could not write the script: ${p.reason}`,

    // The starters a new script begins from.
    "starter.blank": "Blank",
    "starter.blankDescription": "Reads the branch it runs on and returns it.",
    "starter.launch": "Launch an action",
    "starter.launchDescription":
      "Launches an action on its target, waits for its run and tells me how it ended.",
  },
})

export default [ScriptMessages]
