import { Refused } from "@daive/sdk/contracts"
import { definePlugin, setting, tool } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { BrowserMessages } from "../messages.ts"
import { PanelInput } from "./input.ts"
import { BrowserState, Frame } from "./state.ts"

export * from "./address.ts"
export * from "./input.ts"
export * from "./state.ts"

export const PLUGIN_ID = "browser"

/** The element a gesture is on: its reference in the last text read, and Claude's words for it. */
const Ref = Schema.String.check(Schema.isPattern(/^@?e\d+$/))
const Words = Schema.String.check(Schema.isMaxLength(200))

/** What the tools take, and what Claude reads to decide when to call them. */
export const BROWSER_TOOLS = {
  open: tool({
    description:
      "Open a web page (http or https) in the browser of this session, and read it. This browser is not the person's: none of their tabs, cookies or accounts. To follow a link, prefer opening its address over clicking it.",
    parameters: Schema.Struct({ url: Schema.String.check(Schema.isMaxLength(4000)) }),
  }),
  snapshot: tool({
    description:
      "Read the open page as text, with a reference ([ref=e7]) on each element you can act on. `all` gives every text of the page; without it, what can be acted on and the headings.",
    parameters: Schema.Struct({ all: Schema.optionalKey(Schema.Boolean) }),
  }),
  screenshot: tool({
    description: "Take a picture of the open page. Returns the path of an image you can read.",
    parameters: Schema.Struct({}),
  }),
  log: tool({
    description: "Read the page's console, its errors, and its requests that failed.",
    parameters: Schema.Struct({}),
  }),
  wait: tool({
    description:
      "Wait until the page shows a text, or a number of seconds (25 at most), then read it.",
    parameters: Schema.Struct({
      text: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(500))),
      seconds: Schema.optionalKey(Schema.Number),
    }),
  }),
  go: tool({
    description: "Go back, forward, or reload the page.",
    parameters: Schema.Struct({ to: Schema.Literals(["back", "forward", "reload"]) }),
  }),
  scroll: tool({
    description: "Scroll the page down by a number of pixels; up with a negative number.",
    parameters: Schema.Struct({ by: Schema.Int }),
  }),
  click: tool({
    description:
      "Click an element of the page, by its reference. `element` says in words which one you mean.",
    parameters: Schema.Struct({
      ref: Ref,
      element: Words,
      twice: Schema.optionalKey(Schema.Boolean),
    }),
  }),
  fill: tool({
    description: "Replace what a field holds with a text.",
    parameters: Schema.Struct({
      ref: Ref,
      element: Words,
      text: Schema.String.check(Schema.isMaxLength(10_000)),
    }),
  }),
  choose: tool({
    description: "Choose values in a list (`values`), or set a checkbox or a radio (`checked`).",
    parameters: Schema.Struct({
      ref: Ref,
      element: Words,
      values: Schema.optionalKey(Schema.Array(Schema.String)),
      checked: Schema.optionalKey(Schema.Boolean),
    }),
  }),
  press: tool({
    description: "Press a key on the focused element, e.g. Enter or Control+a.",
    parameters: Schema.Struct({ key: Schema.String.check(Schema.isPattern(/^[\w+ -]{1,40}$/)) }),
  }),
  dialog: tool({
    description:
      "Accept or dismiss the box (alert, confirm, prompt) that blocks the page. `text` answers a prompt.",
    parameters: Schema.Struct({
      accept: Schema.Boolean,
      text: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(1000))),
    }),
  }),
}

const session = { session: Schema.String }

/** What the panel calls. */
export class BrowserRpcs extends RpcGroup.make(
  Rpc.make("WatchBrowser", { payload: session, success: BrowserState, stream: true }),
  /** The latest picture only: one a slow page missed is dropped. */
  Rpc.make("WatchFrames", { payload: session, success: Frame, error: Refused, stream: true }),
  /** What Claude reads of the page, whole. */
  Rpc.make("ReadAsText", {
    payload: session,
    success: Schema.Struct({ text: Schema.String }),
    error: Refused,
  }),
  /** Sends the session's browser to what I typed, starting it. */
  Rpc.make("OpenAddress", {
    payload: { ...session, address: Schema.String },
    error: Refused,
  }),
  Rpc.make("StopBrowser", { payload: session, error: Refused }),
  /** The page is mine once Claude's gesture in flight is done; its next ones wait. */
  Rpc.make("TakeHand", { payload: session, error: Refused }),
  Rpc.make("GiveHand", { payload: session, error: Refused }),
  /** The three below are refused without the hand. */
  Rpc.make("SendInput", {
    payload: { ...session, inputs: Schema.Array(PanelInput).check(Schema.isMaxLength(2000)) },
    error: Refused,
  }),
  Rpc.make("GoTo", {
    payload: { ...session, to: Schema.Literals(["back", "forward", "reload"]) },
    error: Refused,
  }),
  Rpc.make("AnswerDialog", {
    payload: { ...session, accept: Schema.Boolean, text: Schema.optionalKey(Schema.String) },
    error: Refused,
  }),
) {}

/** The handle: the server, the web, the sandbox and the tests import it. */
export const Browser = definePlugin(PLUGIN_ID, {
  rpcs: BrowserRpcs,
  settings: {
    /** Where Claude clicks and types without a card, as on my machine. */
    trusted: setting.origins({
      label: BrowserMessages.text("settings.trusted"),
      help: BrowserMessages.text("settings.trustedHelp"),
      placeholder: "https://staging.example.com",
    }),
  },
  tools: BROWSER_TOOLS,
})
