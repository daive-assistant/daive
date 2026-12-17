import { renameSync, writeFileSync } from "node:fs"
import { Redacted } from "effect"
import { takeAccessToken } from "../../../src/server/platform/Config.ts"

/**
 * Started by `AccessToken.test.ts` as the command starts a server (`startServer`): reads the token
 * as a server does, writes what it got in the file its first argument names, then stays until it
 * is stopped, so that the test can read its environment as another process would.
 */
const given = await takeAccessToken()
const out = process.argv[2]
if (out !== undefined) {
  // Whole or not at all: the test reads the file as soon as it is there.
  writeFileSync(
    `${out}.part`,
    JSON.stringify({ token: given === null ? null : Redacted.value(given), env: process.env }),
  )
  renameSync(`${out}.part`, out)
}
setInterval(() => {}, 60_000)
