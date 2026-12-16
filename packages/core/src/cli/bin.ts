#!/usr/bin/env node
import { parse, USAGE } from "./commands.ts"
import { run } from "./launch.ts"

/** `daive`: the command a project runs itself with. */
const parsed = parse(process.argv.slice(2))
if (parsed._tag === "Run") process.exitCode = await run(parsed.asked)
else if (parsed.problem === null) console.log(USAGE)
else {
  console.error(`${parsed.problem}\n\n${USAGE}`)
  process.exitCode = 2
}
