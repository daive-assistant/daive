import {
  attemptPassed,
  type CheckAttempt,
  type CheckEnd,
  type CheckRound,
  fenceUntrusted,
} from "@daive/sdk/contracts"

/** How much of what the failed commands printed the repair gives Claude, in characters, in all. */
export const REPAIR_OUTPUT_AT_MOST = 30_000

/** The line between the start and the end of an output cut in the middle. */
const CUT = "\n[…]\n"

/**
 * Whether `round` deserves the one repair: a command at least really ran and failed. A command not
 * found (127), not executable (126), or one my shell could not start is not Claude's fault. Pure.
 */
export const worthRepairing = (round: Pick<CheckRound, "attempts">): boolean =>
  round.attempts.some((attempt) => !attemptPassed(attempt) && ranAndFailed(attempt))

/** Whether `attempt` really ran: neither 126, 127, nor a shell that did not start. */
const ranAndFailed = (attempt: CheckAttempt): boolean => {
  const end = (attempt.second ?? attempt).end
  switch (end._tag) {
    case "Exited":
      return end.code !== 126 && end.code !== 127
    case "TimedOut":
      return true
    case "NotStarted":
      return false
  }
}

/** How a command ended, in the words Claude reads. */
const endOf = (end: CheckEnd): string => {
  switch (end._tag) {
    case "Exited":
      return `exit ${end.code}`
    case "TimedOut":
      return `stopped after ${end.seconds} s`
    case "NotStarted":
      return "could not start"
  }
}

/** `text` in `room` characters at most: a third from its start, the rest from its end. */
export const cutTo = (text: string, room: number): string => {
  if (text.length <= room) return text
  if (room <= CUT.length) return text.slice(text.length - room)
  const kept = room - CUT.length
  const head = Math.floor(kept / 3)
  return `${text.slice(0, head)}${CUT}${text.slice(text.length - (kept - head))}`
}

/** What a failed command printed, its streams one after the other. */
const printedOf = (attempt: CheckAttempt): string => {
  const last = attempt.second ?? attempt
  const out = last.stdout.trimEnd()
  const err = last.stderr.trimEnd()
  return out === "" ? err : err === "" ? out : `${out}\n${err}`
}

/**
 * Shares `room` among `lengths`: none gets more than it needs, and what a short one leaves goes to
 * the others. The shares, in the order of `lengths`.
 */
const sharesOf = (lengths: ReadonlyArray<number>, room: number): ReadonlyArray<number> => {
  const shares = lengths.map(() => 0)
  const order = lengths.map((length, at) => ({ length, at })).sort((a, b) => a.length - b.length)
  let left = room
  order.forEach(({ length, at }, i) => {
    const share = Math.min(length, Math.floor(left / (order.length - i)))
    shares[at] = share
    left -= share
  })
  return shares
}

/**
 * The message that gives Claude the work back once, after `round` failed: which commands failed,
 * what to do and not to do, then each failed command with how it ended and what it printed, fenced
 * as text written by others. What they printed shares `REPAIR_OUTPUT_AT_MOST` characters in all,
 * each cut in the middle when it must be. The same text whatever the kind. Pure.
 */
export const repairMessage = (round: Pick<CheckRound, "attempts">): string => {
  const failed = round.attempts.filter((attempt) => !attemptPassed(attempt))
  const printed = failed.map(printedOf)
  const shares = sharesOf(
    printed.map((text) => text.length),
    REPAIR_OUTPUT_AT_MOST,
  )
  const head = [
    `Daive ran this project's checks on your work. These failed: ${failed.map((one) => one.name).join(", ")}.`,
    "Fix the cause, then declare your result again. This is your only chance: after it, the checks decide.",
    "Do not weaken, skip or delete a test to make it pass. If a test is wrong, or if a failure has nothing to do with your work, leave it and say so in your result.",
  ].join("\n")
  const parts = failed.map((attempt, at) => {
    const title = `${attempt.name} · \`${attempt.run.replaceAll("`", "'")}\` · ${endOf((attempt.second ?? attempt).end)}`
    const text = cutTo(printed[at] ?? "", shares[at] ?? 0)
    return text === ""
      ? `${title}\nIt printed nothing.`
      : `${title}\n${fenceUntrusted(text, "team")}`
  })
  return [head, ...parts].join("\n\n")
}
