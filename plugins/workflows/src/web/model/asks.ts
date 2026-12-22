import { askWaitId, isWaitForMe, type RunStepView, type Wait } from "@daive/sdk/contracts"

/** The step a question of the engine is about: its id is the step's key, then maybe `:<what>`. */
const askOf = (key: string, id: string): boolean => {
  const own = askWaitId(key)
  return id === own || id.startsWith(`${own}:`)
}

/**
 * The heads as they are to be told, with what the run waits for: a step whose question, or whose
 * run, waits for me is at work in the journal, and needs me on its card. Pure.
 */
export const withAsks = (
  heads: ReadonlyMap<string, RunStepView>,
  waits: ReadonlyArray<Wait>,
): ReadonlyMap<string, RunStepView> => {
  const asked = waits.filter(isWaitForMe)
  if (asked.length === 0) return heads
  let changed = false
  const told = new Map<string, RunStepView>()
  for (const [key, head] of heads) {
    const needsMe =
      head.state === "working" &&
      asked.some((wait) =>
        wait._tag === "Child" ? wait.run === head.run : wait._tag === "Ask" && askOf(key, wait.id),
      )
    if (needsMe) changed = true
    told.set(key, needsMe ? { ...head, state: "needsMe" } : head)
  }
  return changed ? told : heads
}
