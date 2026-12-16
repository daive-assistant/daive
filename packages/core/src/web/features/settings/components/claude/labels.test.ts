import { assert, describe, it } from "@effect/vitest"
import { SECTIONS, SETTINGS } from "../../model/claudeCatalog.ts"
import { HOOK_EVENTS } from "../../model/claudeHooks.ts"
import { ClaudeWebMessages } from "./messages.ts"

describe("the texts of Settings > Claude", () => {
  it("names each setting, its help, its group, each hook event and each section", () => {
    const messages: Readonly<Record<string, unknown>> = ClaudeWebMessages.messages.en
    for (const setting of SETTINGS) {
      assert.isString(messages[`s_${setting.id}`], `s_${setting.id}`)
      assert.isString(messages[`s_${setting.id}Help`], `s_${setting.id}Help`)
      assert.isString(messages[`g_${setting.group}`], `g_${setting.group}`)
    }
    for (const event of HOOK_EVENTS) {
      assert.isString(messages[`e_${event}`], `e_${event}`)
    }
    for (const section of SECTIONS) {
      assert.isString(messages[`sec_${section}`], `sec_${section}`)
      assert.isString(messages[`sec_${section}Intro`], `sec_${section}Intro`)
    }
  })
})
