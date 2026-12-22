import { Option, Schema } from "effect"
import { type FormAnswer, FormError, Values } from "./template.ts"

/**
 * What the page of Daive and a template's frame say to each other, by `postMessage` alone. The
 * frame has no origin of its own (`sandbox="allow-scripts"`), so a message is known by the window
 * it comes from, then by its shape: anything else is dropped. The frame's side reads what the page
 * sends with a check of its own (`web/library/show.ts`): it carries no library.
 */
export const BRIDGE = "daive-template"

/** To the frame: what it shows, whole, each time it changes. */
export const ShowMessage = Schema.Struct({
  daive: Schema.Literal(BRIDGE),
  type: Schema.Literal("show"),
  inputs: Values,
  data: Values,
  theme: Schema.Literals(["light", "dark"]),
})
export type ShowMessage = typeof ShowMessage.Type

const message = { daive: Schema.Literal(BRIDGE) }

/** From the frame. */
export const FrameMessage = Schema.Union([
  /** Its code runs: it waits for what to show. */
  Schema.Struct({ ...message, type: Schema.Literal("ready") }),
  /** The height of what it shows, px. */
  Schema.Struct({
    ...message,
    type: Schema.Literal("height"),
    height: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1_000_000 })),
  }),
  /** The view threw; `null` once it shows again. */
  Schema.Struct({
    ...message,
    type: Schema.Literal("failed"),
    message: Schema.NullOr(Schema.String.check(Schema.isMaxLength(2_000))),
  }),
  /** A form is filled in (`onSuccess`), or a view says it cannot go on (`onError`). */
  Schema.Struct({ ...message, type: Schema.Literal("success"), outputs: Values }),
  Schema.Struct({ ...message, type: Schema.Literal("error"), error: FormError }),
])
export type FrameMessage = typeof FrameMessage.Type

const decode = Schema.decodeUnknownOption(FrameMessage)

/** `value` when it is a message of a frame, else `null`. */
export const frameMessageOf = (value: unknown): FrameMessage | null =>
  Option.getOrNull(decode(value))

/** The answer a form gives by `message`; `null` for any other message. */
export const answerOf = (message: FrameMessage): FormAnswer | null =>
  message.type === "success"
    ? { _tag: "Success", outputs: message.outputs }
    : message.type === "error"
      ? { _tag: "Error", error: message.error }
      : null

/** The heights a frame in a page may take, px: past the last, it scrolls. */
export const FRAME_HEIGHT = { min: 64, first: 240, max: 1_600 } as const

/** The height a frame that says `height` gets. */
export const boundedHeight = (height: number): number =>
  Math.min(FRAME_HEIGHT.max, Math.max(FRAME_HEIGHT.min, Math.ceil(height)))
