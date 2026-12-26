import { EVENT_LIMITS, Refused, subagentKeyOf } from "@daive/sdk/contracts"
import { Catalog, defineServerPlugin, Events, Runs } from "@daive/sdk/server"
import { Clock, Effect, Layer, Option, Stream } from "effect"
import { AgentMessages } from "../messages.ts"
import type { Subscription } from "../shared/document.ts"
import { AgentsPlugin } from "../shared/plugin.ts"
import { AgentRpcs } from "../shared/rpcs.ts"
import { subagentStandingOf } from "../shared/subagent.ts"
import { AgentDrafts } from "./application/AgentDrafts.ts"
import { AgentStore } from "./application/AgentStore.ts"
import { AuthorTools, makeFollowRename, makeOpenAuthor } from "./application/Author.ts"
import { registerAgentKind } from "./application/agentKind.ts"
import { AgentCraft } from "./application/craft.ts"
import { AgentPermissions } from "./application/permissions.ts"
import { AGENT_KIND } from "./domain/agent.ts"
import { rehearse } from "./domain/rehearsal.ts"

export { AgentDrafts, draftEntryOf, draftWordsOf } from "./application/AgentDrafts.ts"
export { AgentStore, entryOf, textOf } from "./application/AgentStore.ts"
export { makeAgentKind } from "./application/agentKind.ts"
export * from "./domain/agent.ts"
export * from "./domain/rehearsal.ts"

/** The agents' RPCs: a hand over to the store, the drafts and the author. */
const Handlers = AgentRpcs.toLayer(
  Effect.gen(function* () {
    const store = yield* AgentStore
    const drafts = yield* AgentDrafts
    const openAuthor = yield* makeOpenAuthor
    const followRename = yield* makeFollowRename
    const events = yield* Events
    const runs = yield* Runs
    const catalog = yield* Catalog

    /** The kinds of event declared now. */
    const kindsNow = Effect.map(Stream.runHead(events.kinds), (declared) =>
      Option.getOrElse(declared, () => []),
    )

    /**
     * `subscription` of `agent` replayed on the journal: the events of its name (a page of them),
     * the runs of the agent, and the agent it offers as a letter would name it.
     */
    const rehearseOne = Effect.fn("agents.Rehearsal.rehearse")(function* (
      agent: string,
      subscription: Subscription,
    ) {
      const kind = (yield* kindsNow).find((one) => one.name === subscription.on)
      if (kind === undefined) {
        return yield* new Refused({
          message: AgentMessages.text("issue.subscriptionEventUnknown", { on: subscription.on }),
        })
      }
      const viewed = yield* events.view({ names: [subscription.on], limit: EVENT_LIMITS.page })
      const ran = yield* runs.list({ subject: `${AGENT_KIND}:${agent}`, limit: 1_000 })
      const offered =
        subscription.offer === undefined ? undefined : yield* store.get(subscription.offer)
      // Offered as a session would offer it: a file without problems, every input sourced.
      const offeredDocument =
        offered?.document === undefined ||
        offered.document === null ||
        offered.issues.length > 0 ||
        subagentStandingOf(offered.document)._tag !== "Offered"
          ? null
          : offered.document
      const targets = kind.entity === undefined ? [] : yield* catalog.targets(kind.entity)
      return rehearse({
        // `list` takes a prefix: `fix` would also give `fix-ci`'s.
        runs: ran.filter((run) => run.subject.name === agent),
        events: viewed.events,
        total: viewed.total,
        kind,
        subscription,
        offer:
          offeredDocument === null || subscription.offer === undefined
            ? null
            : {
                key: subagentKeyOf({ kind: AGENT_KIND, name: offeredDocument.name }, new Set()),
                label:
                  offeredDocument.label.trim() === ""
                    ? offeredDocument.name
                    : offeredDocument.label,
                start: "ask",
              },
        now: yield* Clock.currentTimeMillis,
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        labelOf: (entity) =>
          targets.find((one) => one.ref.kind === entity.kind && one.ref.id === entity.id)?.label ??
          entity.id,
      })
    })

    return AgentRpcs.of({
      WatchAgents: () => store.entries,
      // A rename moves its file: its docked authors follow it.
      SaveAgent: ({ document, previous, base }) =>
        followRename(previous, document, store.save(document, previous, base)),
      DeleteAgent: ({ name }) => store.remove(name),
      WatchAgentDrafts: () => drafts.changes,
      CreateAgentDraft: (input) => drafts.create(input),
      WatchAgentDraft: ({ id }) => drafts.watch(id),
      WriteAgentDraft: ({ id, document, base }) => drafts.write(id, document, base),
      DiscardAgentDraft: ({ id }) => drafts.discard(id),
      PromoteAgentDraft: ({ id, document }) => drafts.promote(id, document),
      ListSubscribableEvents: ({ kinds }) =>
        Effect.map(kindsNow, (declared) =>
          declared.filter(
            (kind) =>
              kind.entity !== undefined && (kinds.includes("*") || kinds.includes(kind.entity)),
          ),
        ),
      RehearseSubscription: ({ agent, subscription }) => rehearseOne(agent, subscription),
      OpenAuthor: (input) => openAuthor(input),
    })
  }),
)

/** The `agent` kind of action, for as long as the plugin is loaded. */
const Kind = Layer.effectDiscard(registerAgentKind)

/**
 * The server side of the agents: the files of the project's agents (`<project>/agents/`), the
 * drafts of new ones, the `agent` kind of action and the Author ("Create with Claude"). It registers
 * its kind and the Author's tools through the `Catalog` facet.
 */
export default defineServerPlugin(AgentsPlugin, {
  layer: Layer.mergeAll(Handlers, Kind, AuthorTools, AgentCraft, AgentPermissions).pipe(
    Layer.provideMerge(AgentDrafts.layer),
    Layer.provideMerge(AgentStore.layer),
  ),
})
