import { assert, describe, it } from "@effect/vitest"
import {
  approvalOfFolder,
  comparePaths,
  digestOf,
  fingerprintsOfTexts,
  isDigestedPath,
} from "./folderDigest.ts"

/** A hash that shows what it hashed: the order and the content are what these tests read. */
const shown = (data: string | Uint8Array): string =>
  `#${typeof data === "string" ? data : new TextDecoder().decode(data)}`

describe("a folder's fingerprints, from its files' texts", () => {
  it("keeps the files that count, a folder's names before the next name of its parent", () => {
    const fingerprints = fingerprintsOfTexts(
      {
        "script.ts": "s",
        "lib.ts": "l",
        "lib/a.ts": "a",
        "tsconfig.json": "{}",
        "lib/tsconfig.json": "{}",
        ".DS_Store": "x",
        ".vscode/settings.json": "{}",
        "lib/.data.json": "d",
      },
      shown,
    )
    assert.deepStrictEqual(fingerprints, [
      { path: "lib/.data.json", hash: "#d" },
      { path: "lib/a.ts", hash: "#a" },
      { path: "lib/tsconfig.json", hash: "#{}" },
      { path: "lib.ts", hash: "#l" },
      { path: "script.ts", hash: "#s" },
    ])
  })

  it("reads a path as each of its names", () => {
    assert.isTrue(isDigestedPath("lib/tsconfig.json"))
    assert.isFalse(isDigestedPath("tsconfig.json"))
    assert.isFalse(isDigestedPath("lib/.idea/x.ts"))
    assert.isTrue(comparePaths("lib/a.ts", "lib.ts") < 0)
    assert.isTrue(comparePaths("lib", "lib/a.ts") < 0)
    assert.strictEqual(comparePaths("a", "a"), 0)
  })

  it("digests each fingerprint by path and hash, and approves with it", () => {
    const fingerprints = [
      { path: "lib/a.ts", hash: "1" },
      { path: "script.ts", hash: "2" },
    ]
    assert.strictEqual(digestOf(fingerprints, shown), "#lib/a.ts\u00001\nscript.ts\u00002\n")
    assert.deepStrictEqual(approvalOfFolder(fingerprints, 7, shown), {
      digest: "#lib/a.ts\u00001\nscript.ts\u00002\n",
      files: fingerprints,
      at: 7,
    })
  })
})
