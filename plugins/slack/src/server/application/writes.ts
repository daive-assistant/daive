import type { OperationPreview, Text, Value } from "@daive/sdk/contracts"
import { Catalog, OperationFailed, type OperationSpec } from "@daive/sdk/server"
import { Effect, type Scope } from "effect"
import { SlackMessages as M } from "../../messages.ts"
import { CHANNEL, SlackPlugin, tsOfThreadId } from "../../shared/index.ts"
import { addressOf, channelIn, channelOfThreadId } from "../domain/threads.ts"
import { REPLY_MAX } from "../domain/writes.ts"
import type { SlackFeed } from "./feed.ts"
import type { Threads } from "./threads.ts"
import { type Account, checkBody, refusal, type WriteFailed, type Writer } from "./writer.ts"

/**
 * What every write of the plugin to Slack holds, whoever calls it (a session's operation, the code
 * I write): refused while writing is off, before any card and again when it runs; a preview of
 * exactly what leaves; Slack's refusal said in my words, and `Do not retry` in English for the
 * model. What it sends goes through the one door, the writer (`writer.ts`).
 */

/** Why a write is refused before anything is shown or sent: writing is off in the settings. */
const writesOff = () =>
  new OperationFailed({
    message: M.text("write.off"),
    reason:
      "Daive may not post to Slack: the person did not allow it in the Slack settings. Nothing was sent. Do not retry.",
  })

/** A write of the plugin, on no target, but for what every write holds. */
export interface WriteSpec {
  /** Its name in the plugin. */
  readonly id: string
  readonly label: Text
  readonly description: string
  readonly inputs: OperationSpec<null>["inputs"]
  readonly outputs: OperationSpec<null>["outputs"]
  /**
   * What the card shows of what leaves, besides the write's label: the text as it reads there, and
   * the other effects. What must hold first is checked here, before the card, and again by `run`.
   */
  readonly preview: (
    input: Readonly<Record<string, Value>>,
  ) => Effect.Effect<Pick<OperationPreview, "text" | "facts">, OperationFailed>
  /** The button that lets it leave. */
  readonly allow: Text
  readonly run: OperationSpec<null>["run"]
}

/**
 * `spec` as an operation, `effect: "write"`: its preview and its run each check first that writing
 * is on (`writesAllowed`, read each time: the setting may change while a card waits). The plugin's
 * writes are all made with it.
 */
export const writeFunction = (
  spec: WriteSpec,
  writesAllowed: Effect.Effect<boolean>,
): OperationSpec<null> => {
  const allowed = Effect.flatMap(writesAllowed, (on) =>
    on ? Effect.void : Effect.fail(writesOff()),
  )
  return {
    id: spec.id,
    kind: CHANNEL,
    targetless: true,
    label: spec.label,
    description: spec.description,
    inputs: spec.inputs,
    outputs: spec.outputs,
    effect: "write",
    trust: "own",
    confirm: {
      preview: (_, input) =>
        Effect.gen(function* () {
          yield* allowed
          const shown = yield* spec.preview(input)
          return {
            operation: `${SlackPlugin.id}.${spec.id}`,
            label: spec.label,
            target: null,
            text: shown.text,
            // Slack reads no Markdown: read as such, the card would hide some of what leaves.
            plain: true,
            facts: shown.facts,
          } satisfies OperationPreview
        }),
      allow: spec.allow,
    },
    run: (target, input) => Effect.andThen(allowed, spec.run(target, input)),
  }
}

/** The cards remembered, at most: a declined one never runs. */
const CARDS_MAX = 200

/** A write that did not leave, or whose end is not known, as an operation's failure. */
export const operationFailedOf = ({ message, reason }: WriteFailed): OperationFailed =>
  new OperationFailed({ message, reason })

/**
 * `post_reply`: Claude's reply, or a script's, in a thread it may read. A card at every call; one in
 * a session nobody is behind is refused by the core before any card. The agent that follows a
 * channel may have me behind it, once I let one of its runs go: `followProblemOf` keeps an agent
 * that names this tool from following any.
 */
export const makePostReply = (parts: {
  readonly writer: Writer
  readonly feed: SlackFeed
  readonly threads: Pick<Threads, "isOpen">
}): OperationSpec<null> => {
  const { writer, feed, threads } = parts
  /** Whom the last card of a reply named, until that reply runs: the oldest go first. */
  const named = new Map<string, Account>()

  /** Claude writes where it may read, nowhere else. */
  const checkOpen = (thread: string) =>
    Effect.gen(function* () {
      if (channelIn(thread) !== null && (yield* threads.isOpen(thread))) return
      yield* refusal(
        M.text("read.thread.refused"),
        "No reply may be posted in this thread: only in those of the channels I follow, those that wait for me and those I opened, by their id.",
      )
    })

  const keyOf = ({ thread, text }: { readonly thread: string; readonly text: string }) =>
    JSON.stringify([thread, text])

  const askedOf = (input: Readonly<Record<string, Value>>) => ({
    thread: String(input.thread).trim(),
    text: String(input.text),
  })

  return writeFunction(
    {
      id: "post_reply",
      label: M.text("operation.reply"),
      description: `Reply in a Slack thread as the person, after they confirm it, at every call, unless the script was approved with this write: one of a channel I follow, one that waits for me, or one I opened. \`thread\` is its id, as read_channel gives it (<channel>:<ts of its first message>), never a link. \`text\` leaves as it reads, ${REPLY_MAX} characters at most: \`@someone\`, \`<!here>\` and any other mention notify nobody. Refused while the person has not allowed posting to Slack. Never retried: when Slack does not answer, read the thread before calling again.`,
      inputs: [
        { name: "thread", type: "string", label: M.text("read.thread.thread") },
        { name: "text", type: "text", label: M.text("operation.reply.text"), multiline: true },
      ],
      outputs: [
        {
          name: "url",
          type: "url",
          label: M.text("operation.reply.url"),
          description: "The address of the reply in Slack.",
          trust: "own",
        },
      ],
      preview: (input) =>
        Effect.gen(function* () {
          const { thread, text } = askedOf(input)
          yield* checkBody(text)
          yield* checkOpen(thread)
          const { place } = yield* feed.now
          const channel = channelOfThreadId(thread)
          const where = place?.channels.get(channel)
          const url = place && addressOf(place.space.url, channel, tsOfThreadId(thread))
          const key = keyOf({ thread, text })
          named.delete(key)
          if (place) named.set(key, { space: place.space, me: place.me })
          for (const old of [...named.keys()].slice(0, -CARDS_MAX)) named.delete(old)
          return {
            // What Slack shows of it, its escapes undone: the very characters it was given.
            text,
            facts: [
              ...(where === undefined
                ? []
                : [
                    {
                      label: M.text(where.shared ? "write.seenOutside" : "write.seenBy"),
                      value: where.private ? where.name : `#${where.name}`,
                    },
                  ]),
              ...(url ? [{ label: M.text("read.thread.thread"), value: url }] : []),
              ...(place ? [{ label: M.text("write.as"), value: place.me.name }] : []),
            ],
          }
        }).pipe(Effect.mapError(operationFailedOf)),
      allow: M.text("operation.reply.allow"),
      run: (_, input) =>
        Effect.gen(function* () {
          const { thread, text } = askedOf(input)
          const key = keyOf({ thread, text })
          const as = named.get(key)
          named.delete(key)
          const id = yield* writer.reply({ thread, body: text, as, ready: checkOpen(thread) })
          const { place } = yield* feed.now
          const url = place && addressOf(place.space.url, channelOfThreadId(id), tsOfThreadId(id))
          return url ? { url } : {}
        }).pipe(Effect.mapError(operationFailedOf)),
    },
    writer.allowed,
  )
}

/** Registers it for as long as the plugin is loaded: for Claude, and for the code I write. */
export const registerWrites = (
  parts: Parameters<typeof makePostReply>[0],
): Effect.Effect<void, never, Catalog | Scope.Scope> =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    const postReply = makePostReply(parts)
    yield* catalog.registerOperation(postReply)
    yield* catalog.registerFunction(postReply)
  })
