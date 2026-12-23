/** My inputs as agent-browser's stream takes them. Pure. */

import type { PanelInput } from "../../shared/index.ts"

const MOUSE = {
  down: "mousePressed",
  up: "mouseReleased",
  move: "mouseMoved",
  wheel: "mouseWheel",
} as const

export const streamMessage = (input: PanelInput): Readonly<Record<string, unknown>> =>
  input._tag === "Mouse"
    ? {
        type: "input_mouse",
        eventType: MOUSE[input.type],
        x: input.x,
        y: input.y,
        button: input.button,
        clickCount: input.clicks,
        deltaX: input.dx,
        deltaY: input.dy,
        modifiers: input.modifiers,
      }
    : {
        type: "input_keyboard",
        eventType: input.type === "down" ? "keyDown" : "keyUp",
        key: input.key,
        code: input.code,
        ...(input.text === "" || input.type === "up" ? {} : { text: input.text }),
        modifiers: input.modifiers,
      }

/** Whether the input may have changed the page: a click's end, or the key that sends a form. */
export const mayChange = (input: PanelInput): boolean =>
  input.type === "up" && (input._tag === "Mouse" || input.key === "Enter")

/** Whether I did something there: moving the pointer and scrolling do not. */
export const isAct = (input: PanelInput): boolean => input.type === "down"
