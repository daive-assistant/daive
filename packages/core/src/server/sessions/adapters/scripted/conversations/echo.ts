import { type Step, step } from "@daive/sdk/sandbox"
import type { DynamicConversation } from "../engine.ts"

/** The cue `hang` waits for: nothing fires it but `Happen("hang")`; an interrupt ends it. */
export const HANG_CUE = "hang"

/** The input of `call <tool> <json>`, or why it cannot be read. */
const inputOf = (json: string): unknown => {
  if (json.trim() === "") return {}
  try {
    return JSON.parse(json)
  } catch {
    return { unreadable: json }
  }
}

/**
 * The conversation of a session that asked for none: the skeleton fake's protocol, which the core's
 * tests speak.
 *
 * - `ask <command>` asks the person to allow a Bash call, then says what they decided (`Allow`,
 *   `Deny`);
 * - `call <tool> <json>` calls the tool `<tool>` Daive gave the session, with `<json>`;
 * - `hang` never answers, until it is interrupted;
 * - `after <cue> <message>` waits for the cue (`Happen`), then answers `<message>` as above: what a
 *   session does while the person is on another page;
 * - anything else is echoed: `echo: <message>`.
 */
export const echo: DynamicConversation = {
  id: "echo",
  answer: (message): ReadonlyArray<Step> => {
    if (message === "hang") return [step.waitCue(HANG_CUE)]
    const after = /^after (\S+) ([\s\S]+)$/.exec(message)
    if (after !== null) return [step.waitCue(after[1] ?? ""), ...echo.answer(after[2] ?? "")]
    if (message.startsWith("ask ")) {
      return [
        step.askPermission({
          tool: "Bash",
          input: { command: message.slice(4) },
          allowed: [step.say("Allow")],
          denied: [step.say("Deny")],
        }),
      ]
    }
    const call = /^call (\S+) ?([\s\S]*)$/.exec(message)
    if (call !== null) return [step.callDaive(call[1] ?? "", inputOf(call[2] ?? ""))]
    return [step.say(`echo: ${message}`)]
  },
}
