import { execFile } from "node:child_process"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/** Files that misuse a plugin's handle, one mistake each, and the config tsc reads them with. */
const FIXTURES = fileURLToPath(new URL("fixtures", import.meta.url))
/** The workspace's own tsc, run by this Node. */
const TSC = fileURLToPath(new URL("../../node_modules/typescript/bin/tsc", import.meta.url))

/** What tsc says of the fixtures, as it prints it without colours. */
const diagnostics = () =>
  new Promise<string>((resolve) => {
    execFile(
      process.execPath,
      [TSC, "--noEmit", "--pretty", "false", "-p", "tsconfig.json"],
      { cwd: FIXTURES },
      (_error, stdout, stderr) => resolve(`${stdout}${stderr}`),
    )
  })

describe("a plugin's handle", () => {
  // The text is TypeScript's: a new version may say it otherwise. Then read it again, and write
  // the new one (`vitest run test/types -u`) only if each line still names the word mistyped.
  it("makes each mistake a type error that names the word", { timeout: 60_000 }, async () => {
    const said = await diagnostics()
    for (const word of [
      "'urll'",
      "'pollEverySecond'",
      "'token'",
      '"severe"',
      "'resolvd'",
      "'nte'",
      "'incidentOpend'",
    ]) {
      expect(said).toContain(word)
    }
    await expect(said).toMatchFileSnapshot("plugin.errors.txt")
  })
})
