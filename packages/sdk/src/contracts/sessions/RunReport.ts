import { fenceUntrusted } from "../actions/template.ts"
import { lettersOf } from "./letters.ts"

/**
 * The letter that tells Claude how the runs it launched (or I launched from its composer) ended:
 * the `runs` letter of `letters.ts`. Pure, on the model of `Command.ts`: Claude Code's transcript
 * keeps it, and the web reads it back from there. Nothing written outside closes it: in the JSON
 * each `<` is written `\u003c`, in an attribute `<`, `"` and `&` are escaped, and a run that read
 * text written by others has its JSON fenced (`fenceUntrusted`).
 */

/** A run as its report tells it. */
export interface ReportedRun {
  readonly id: string
  /** As `core_find_actions` names it, e.g. `script:summarize`. */
  readonly action: string
  /** Its label, in English. */
  readonly label: string
  /** As Claude reads it (`core_runs`): `succeeded`, `failed`, `stopped`… */
  readonly status: string
  /** What Claude reads of it: its target, verdict, summary, outputs or error. */
  readonly data: Readonly<Record<string, unknown>>
  /** It read text written by others: what it gives is fenced as data. */
  readonly outside: boolean
}

/** What the web reads of a report: each run by its id and label; its state comes from the run. */
export interface RunReport {
  readonly runs: ReadonlyArray<{ readonly id: string; readonly label: string }>
}

const OPEN = '<daive-runs version="1">'
const CLOSE = "</daive-runs>"
const ONE =
  "A run launched from this conversation ended. Go on with what the person asked; if nothing is left to do, say in one sentence how it ended."
const MANY =
  "Runs launched from this conversation ended. Go on with what the person asked; if nothing is left to do, say in one sentence how they ended."

/** `text` as an attribute's value: nothing in it closes the attribute or the tag. */
const attribute = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;")

/** An attribute's value as it was before `attribute`. */
const unattribute = (text: string): string =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&")

/** The JSON of `data`, with no `<` that could close the envelope. */
const inertJson = (data: Readonly<Record<string, unknown>>): string =>
  JSON.stringify(data).replace(/</g, "\\u003c")

/** The `runs` letter for `runs`, in the order given: what Claude reads of their ends. */
export const runReportMessageOf = (runs: ReadonlyArray<ReportedRun>): string =>
  [
    OPEN,
    ...runs.flatMap((run) => [
      `<run id="${attribute(run.id)}" action="${attribute(run.action)}" label="${attribute(run.label)}" status="${attribute(run.status)}">`,
      fenceUntrusted(inertJson(run.data), run.outside ? "outside" : "own"),
      "</run>",
    ]),
    CLOSE,
    runs.length === 1 ? ONE : MANY,
  ].join("\n")

const RUN = /<run id="([^"]*)" action="[^"]*" label="([^"]*)" status="[^"]*">/g

/** Reads the `runs` letter of `lettersOf(text)`; `rest`: what I wrote after the letters. */
export const runReportOf = (text: string): { report: RunReport; rest: string } | null => {
  const read = lettersOf(text)
  const letter = read?.letters.find((one) => one.from === "runs")
  if (read === null || letter === undefined) return null
  const runs = [...letter.text.matchAll(RUN)].map(([, id, label]) => ({
    id: unattribute(id ?? ""),
    label: unattribute(label ?? ""),
  }))
  return { report: { runs }, rest: read.rest }
}
