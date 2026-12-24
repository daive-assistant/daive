import { spawn } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"
import { KeeperCore, keeperCode, storageIn, VAULT_FILE } from "../../src/keeper/index.ts"

const BIN = fileURLToPath(new URL("../../src/cli/bin.ts", import.meta.url))
const example = (name: string) =>
  fileURLToPath(new URL(`../../../../examples/${name}`, import.meta.url))

const cleanups: Array<() => unknown> = []
afterEach(() => {
  for (const clean of cleanups.splice(0)) clean()
})

const home = () => {
  const folder = mkdtempSync(join(tmpdir(), "daive-setup-"))
  cleanups.push(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}

/** What `daive setup <step>` answers, a value a line, told `lines`. */
const setup = async (args: ReadonlyArray<string>, lines: ReadonlyArray<unknown> = []) => {
  const child = spawn(process.execPath, [BIN, "setup", ...args], {
    stdio: ["pipe", "pipe", "inherit"],
  })
  let said = ""
  child.stdout.on("data", (chunk) => {
    said += String(chunk)
  })
  child.stdin.end(lines.map((line) => `${JSON.stringify(line)}\n`).join(""))
  await new Promise((done) => child.once("close", done))
  return {
    said,
    answers: said
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line)),
  }
}

const PHRASE = "correct horse battery"
const KEY = "lin_api_1234567890"
const LINEAR_KEY = {
  do: "secret",
  owner: "linear",
  name: "apiKey",
  value: KEY,
  from: null,
  to: "https://api.linear.app/graphql",
}

describe("daive setup", () => {
  it("says what the plugins of a project ask, in words", async () => {
    const { answers } = await setup(["questions", "--project", example("linear")])
    expect(answers).toEqual([
      {
        plugins: [
          {
            plugin: "linear",
            name: "Linear",
            questions: [
              expect.objectContaining({
                name: "apiKey",
                kind: "secret",
                label: "Personal API key",
                to: "https://api.linear.app/graphql",
              }),
            ],
          },
        ],
      },
    ])
  })

  it("makes a vault that my passphrase opens, and says no value", async () => {
    const folder = home()
    const { said, answers } = await setup(
      ["secrets", "--project", example("vault"), "--home", folder],
      [
        LINEAR_KEY,
        { do: "create", phrase: "short" },
        { do: "create", phrase: PHRASE },
        // Nothing listens there: a bridge that does not open is not kept.
        {
          do: "bridge",
          type: "vault/infisical",
          label: "Work",
          fields: { url: "http://127.0.0.1:9", projectId: "p", clientId: "c", clientSecret: "s" },
        },
        LINEAR_KEY,
      ],
    )
    expect(answers[0]).toMatchObject({ vault: "new", bridges: [{ type: "vault/infisical" }] })
    expect(answers.slice(1).map(({ ok }) => ok)).toEqual([false, false, true, false, true])
    expect(said).not.toContain(KEY)
    expect(readFileSync(join(folder, VAULT_FILE), "utf8")).not.toContain(KEY)

    const core = new KeeperCore({
      storage: storageIn(folder),
      code: keeperCode([]),
      page: () => null,
    })
    await core.start()
    await core.unlock(PHRASE)
    expect(core.state()).toMatchObject({
      bridges: [],
      secrets: [{ owner: "linear", name: "apiKey", destinations: ["https://api.linear.app"] }],
    })
  })

  it("leaves a vault that is there to its own page", async () => {
    const folder = home()
    const where = ["secrets", "--project", example("vault"), "--home", folder]
    await setup(where, [{ do: "create", phrase: PHRASE }])
    const before = readFileSync(join(folder, VAULT_FILE), "utf8")
    const { answers } = await setup(where, [{ do: "create", phrase: "another long phrase" }])
    expect(answers).toEqual([{ vault: "there", bridges: [] }])
    expect(readFileSync(join(folder, VAULT_FILE), "utf8")).toBe(before)
  })
})
