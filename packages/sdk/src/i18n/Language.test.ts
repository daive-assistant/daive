import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { detectLanguage, Language } from "./Language.ts"

describe("detectLanguage", () => {
  it("takes English for an English locale", () => {
    assert.strictEqual(detectLanguage(["en-GB", "en-US"]), "en")
    assert.strictEqual(detectLanguage(["EN"]), "en")
  })

  it("takes English for the languages Daive does not speak", () => {
    assert.strictEqual(detectLanguage(["fr-FR", "de-DE"]), "en")
    assert.strictEqual(detectLanguage(["de-DE", "es"]), "en")
  })

  it("falls back to English", () => {
    assert.strictEqual(detectLanguage([]), "en")
    assert.strictEqual(detectLanguage([""]), "en")
  })
})

describe("Language", () => {
  it("decodes en only", () => {
    assert.strictEqual(Schema.decodeUnknownSync(Language)("en"), "en")
    assert.throws(() => Schema.decodeUnknownSync(Language)("de"))
  })
})
