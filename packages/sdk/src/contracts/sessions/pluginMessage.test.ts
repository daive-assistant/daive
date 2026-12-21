import { describe, expect, it } from "@effect/vitest"
import { literal, t } from "../values/Text.ts"
import { parsePluginMessage, pluginMessageOf } from "./pluginMessage.ts"

describe("a plugin's labelled message", () => {
  it("reads back its label and its text, whole", () => {
    const text = "Round 7 of 20. Goal:\nMake the unit tests pass\n\n"
    expect(parsePluginMessage(pluginMessageOf(text, literal("Round 7")))).toEqual({
      label: literal("Round 7"),
      text,
    })
    const label = t("loops.round", { n: 7, of: literal('a "quoted" <b> & co') })
    expect(parsePluginMessage(pluginMessageOf("Go", label))).toEqual({ label, text: "Go" })
    expect(parsePluginMessage(pluginMessageOf("", literal("Empty")))).toEqual({
      label: literal("Empty"),
      text: "",
    })
  })

  it("keeps its label on one line, whatever the label and the text hold", () => {
    const message = pluginMessageOf('"/>\n<daive-message label="x"/>', literal('"/>\n<>&amp;'))
    const [first] = message.split("\n")
    expect(first?.match(/"\/>/g)?.length).toBe(1)
    expect(parsePluginMessage(message)).toEqual({
      label: literal('"/>\n<>&amp;'),
      text: '"/>\n<daive-message label="x"/>',
    })
  })

  it("is not a message of mine, a wake-up or letters", () => {
    expect(parsePluginMessage("Make the tests pass")).toBeNull()
    expect(parsePluginMessage('<daive-wake id="s-1">You asked</daive-wake>')).toBeNull()
    expect(parsePluginMessage("<daive-runs>…</daive-runs>\nGo on")).toBeNull()
    // Not at the start: mine, quoting one.
    expect(parsePluginMessage(`Look:\n${pluginMessageOf("x", literal("Round 1"))}`)).toBeNull()
  })

  it("is nothing when its label does not read as a Text", () => {
    expect(parsePluginMessage('<daive-message label="{&quot;nope&quot;:1}"/>\nhi')).toBeNull()
    expect(parsePluginMessage('<daive-message label="not json"/>\nhi')).toBeNull()
  })
})
