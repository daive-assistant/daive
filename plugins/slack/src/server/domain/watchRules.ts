import { fingerprint, type Rule, type RuleSpec, type Value } from "@daive/sdk/contracts"
import { channelRoute, SlackPlugin, type Watch } from "../../shared/index.ts"

/** The automation of each channel I follow, as the core keeps it (pure). */

/** The event a channel I follow is read on. */
const ON = `${SlackPlugin.id}.channel.message`

/**
 * The rule of `watch`: someone else writes in the channel, and once it is quiet its agent reads it.
 * It names the folder the agent works in, though the channel gives it: another folder is another
 * thing to say yes to. `name` is the channel's. Quiet: the channel's page and the notice of a
 * proposed reply say what came of a reading. Off while I paused it, and while its agent cannot
 * follow a channel (`fits`): it was changed since I picked it.
 */
export const ruleOf = (watch: Watch, name: string, fits = true): RuleSpec => ({
  id: watch.channel,
  name,
  enabled: watch.paused !== true && fits,
  on: [ON],
  where: { channel: watch.channel, mine: false },
  subject: { kind: "agent", name: watch.agent },
  inputs: {},
  workspace: watch.workspace,
  editor: channelRoute(watch.channel),
  gather: { quietMs: watch.quietMs, atMostMs: watch.atMostMs },
  perDay: watch.perDay,
  quiet: true,
})

/** What is saved of `rule`, as a spec: what `Rules.replace` is given to keep it as it is. */
const specOf = (rule: Rule): RuleSpec => ({
  id: rule.id,
  name: rule.name,
  enabled: rule.enabled,
  on: rule.on,
  where: rule.where,
  subject: rule.subject,
  inputs: rule.inputs,
  ...(rule.workspace === undefined ? {} : { workspace: rule.workspace }),
  ...(rule.editor === undefined ? {} : { editor: rule.editor }),
  ...(rule.gather === undefined ? {} : { gather: rule.gather }),
  ...(rule.perDay === undefined ? {} : { perDay: rule.perDay }),
  ...(rule.quiet === true ? { quiet: true } : {}),
})

/**
 * What the core is given: a rule per channel I follow, and nothing else. A watch whose file does
 * not read keeps its last rule, paused, so that my yes is still there once it is repaired.
 */
export const rulesOf = (input: {
  readonly watches: Iterable<Watch>
  /** The channels whose file does not read. */
  readonly unreadable: ReadonlyArray<string>
  readonly saved: ReadonlyArray<Rule>
  /** The channel's name, when it is known. */
  readonly nameOf: (channel: string) => string | undefined
  /** Whether the agent `name` can follow a channel, as far as Daive knows. */
  readonly fits: (name: string) => boolean
}): ReadonlyArray<RuleSpec> => {
  const { unreadable, saved, nameOf, fits } = input
  const savedOf = (id: string) => saved.find((rule) => rule.id === id)
  const watches = [...input.watches]
  return [
    ...watches.map((watch) => {
      const name = nameOf(watch.channel)
      return ruleOf(
        watch,
        name === undefined ? (savedOf(watch.channel)?.name ?? watch.channel) : `#${name}`,
        fits(watch.agent),
      )
    }),
    ...unreadable.flatMap((id) => {
      const last = savedOf(id)
      return last === undefined || watches.some((one) => one.channel === id)
        ? []
        : [{ ...specOf(last), enabled: false }]
    }),
  ]
}

/** Whether `saved` already says `specs`: then nothing is replaced. */
export const isSaved = (specs: ReadonlyArray<RuleSpec>, saved: ReadonlyArray<Rule>): boolean => {
  const printOf = (list: ReadonlyArray<RuleSpec>) =>
    fingerprint(list.toSorted((a, b) => (a.id < b.id ? -1 : 1)) as unknown as Value)
  return printOf(specs) === printOf(saved.map(specOf))
}
