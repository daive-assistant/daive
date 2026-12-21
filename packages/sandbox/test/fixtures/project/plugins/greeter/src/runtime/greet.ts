// The fake program of the greeter's sandbox entry (`clis`): appends its arguments, as one JSON
// line, to `<HOME>/greet-calls.jsonl`. Node alone.
import { appendFileSync } from "node:fs"
import { join } from "node:path"

appendFileSync(
  join(process.env.HOME ?? ".", "greet-calls.jsonl"),
  `${JSON.stringify(process.argv.slice(2))}\n`,
)
