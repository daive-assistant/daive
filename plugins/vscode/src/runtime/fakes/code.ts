/**
 * The sandbox's `code` (`clis`): it stands for VS Code's command, never the real one. It writes the
 * arguments of each call, one JSON array a line, to `<user-home>/code-calls.jsonl` (the sandbox's
 * `HOME`), and answers `--version` as VS Code does. Run by the sandbox's node, from its `<home>/bin`.
 */
import { appendFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

/** The file the calls are written to, in the user home of the sandbox. */
const CALLS = "code-calls.jsonl"

/** What `code --version` prints: its version, its commit, its architecture. */
const VERSION = ["1.151.0", "0000000000000000000000000000000000000000", "arm64"]

const args = process.argv.slice(2)
appendFileSync(join(homedir(), CALLS), `${JSON.stringify(args)}\n`)
if (args.includes("--version")) process.stdout.write(`${VERSION.join("\n")}\n`)
