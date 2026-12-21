// A fake program of the core's tests: appends its arguments, as one JSON line, to
// `<HOME>/cli-calls.jsonl`, and prints them.
import { appendFileSync } from "node:fs"
import { join } from "node:path"

const args = process.argv.slice(2)
appendFileSync(join(process.env.HOME ?? ".", "cli-calls.jsonl"), `${JSON.stringify(args)}\n`)
process.stdout.write(JSON.stringify(args))
