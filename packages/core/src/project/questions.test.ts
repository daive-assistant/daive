import type { SettingsField } from "@daive/sdk/contracts"
import { isLiteral, literal } from "@daive/sdk/i18n"
import { describe, expect, it } from "vitest"
import { questionsIn } from "./questions.ts"

const words = (text: SettingsField["label"]) => (isLiteral(text) ? text.literal : text.key)
const ask = (fields: ReadonlyArray<SettingsField>) => questionsIn(fields, words)

const TOKEN = { type: "secret", name: "token", label: literal("Token"), required: true } as const
const URL_FIELD = { type: "text", format: "url", name: "url", label: literal("Address") } as const

describe("questionsIn", () => {
  it("asks what is required and has no default, and nothing else", () => {
    const asked = ask([
      { ...URL_FIELD, required: true, placeholder: "https://acme.com" },
      { type: "text", name: "user", label: literal("User"), required: true, default: "me" },
      { type: "text", name: "note", label: literal("Note") },
      { type: "toggle", name: "writes", label: literal("Writes"), default: false },
      { ...TOKEN, name: "other", required: false },
    ])
    expect(asked.map(({ name, kind }) => [name, kind])).toEqual([["url", "url"]])
    expect(asked[0]?.placeholder).toBe("https://acme.com")
  })

  it("says where a secret goes: an address, a setting's default, or an answer to come", () => {
    const to = (sentTo: string, url: Partial<Extract<SettingsField, { type: "text" }>>) => {
      const token = ask([
        { ...URL_FIELD, ...url },
        { ...TOKEN, sentTo },
      ]).find(({ kind }) => kind === "secret")
      return [token?.to, token?.toAnswerOf]
    }
    expect(to("https://api.acme.com", {})).toEqual(["https://api.acme.com", null])
    expect(to("url", { default: "https://acme.com/graphql" })).toEqual([
      "https://acme.com/graphql",
      null,
    ])
    expect(to("url", { required: true })).toEqual([null, "url"])
    // Nobody knows: it is typed in Daive, once the setting is.
    expect(to("url", {})).toEqual([null, null])
  })
})
