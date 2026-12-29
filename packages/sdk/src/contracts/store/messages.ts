import { defineMessages, type Formatters, type Text } from "../../i18n/index.ts"

/**
 * What the store says, namespace `core.store`: the words of a data source's state, the refusals
 * of its RPCs, and why a plugin's declaration of its store is not one (told on the plugin, whose
 * load it fails).
 */
export const StoreMessages = defineMessages("core.store", {
  en: {
    "state.idle": "Not read yet",
    "state.reading": "Reading",
    "state.ok": "Up to date",
    "state.failing": "Failing",
    "source.limited": "Rate limited",
    "source.limitedNext": (p: { in: string }) => `Rate limited · next read ${p.in}`,
    /** Its next read is due within the minute, or is waiting for its turn. */
    "source.limitedSoon": "Rate limited · next read soon",
    /** What a sync line says (`syncLineOf`): its reads, and whether its service says what changes. */
    "source.synced": (p: { at: number; now: number }, f: Formatters) =>
      `Synced ${f.relativeTime(p.at, p.now)}`,
    "source.failingSince": (p: { since: number }, f: Formatters) =>
      `Failing since ${f.time(p.since)}`,
    "source.live": "Live",
    "source.notLive": (p: { every: string }) => `Not live · asking every ${p.every}`,
    /** The same, when how often is not known. */
    "source.notLiveShort": "Not live",
    /** How often Daive asks, inside "asking every …". */
    "every.minute": "minute",
    "every.minutes": (p: { minutes: number }, f: Formatters) => `${f.number(p.minutes)} minutes`,
    /** Where a channel stands (`channelLineOf`). */
    "channel.connecting": "Connecting",
    "channel.open": (p: { since: number; last: number; now: number }, f: Formatters) =>
      `Live since ${f.time(p.since)} · last signal ${f.relativeTime(p.last, p.now)}`,
    "channel.quiet": (p: { since: number }, f: Formatters) =>
      `Live since ${f.time(p.since)} · no signal yet`,
    "channel.shared":
      "Live, but shared: another connection of this app takes some of the signals. Daive keeps asking too.",
    /** `in`: "in 40 s", or "now" while it is being tried. */
    "channel.lost": (p: { since: number; in: string }, f: Formatters) =>
      `Lost at ${f.time(p.since)} · next try ${p.in}. Daive keeps asking meanwhile.`,
    "channel.refused": (p: { service: string }) =>
      `${p.service} refused the connection. Check its token in Settings.`,
    "channel.limited": (p: { at: number }, f: Formatters) =>
      `Rate limited · next try ${f.time(p.at)}`,
    "channel.limitedNow": "Rate limited · next try now",
    "channel.notSetUp": (p: { every: string }) => `Not set up: Daive asks every ${p.every}.`,
    /** The same, when nothing is asked for, or how often is not known. */
    "channel.notSetUpShort": "Not set up",
    "channel.reconnect": "Reconnect",
    unknownSource: "No plugin reads this data source.",
    unknownChannel: "No plugin opens this channel.",
    /** Why a channel is not open, when the core says it and not its plugin. */
    "channelLost.noAnswer": "The service did not open the connection in time.",
    "channelLost.quiet": "The service went quiet: the connection is taken for dead.",
    "channelLost.ends": "The service closes each connection soon after it opened.",
    /** What a run's body reads by a whole name (`RunScope.stores`) and no plugin declares. */
    unknownKind: (p: { kind: string }) =>
      `No plugin of this project keeps rows of ${p.kind}: give the whole name of a kind, as <plugin>.<kind>.`,
    unknownSourceNamed: (p: { source: string }) =>
      `No plugin of this project has the data source ${p.source}: give its whole name, as <plugin>.<source>.`,
    unknownField: (p: { kind: string; field: string }) =>
      `${p.kind} has no field ${p.field} to narrow by: only the fields its plugin declares.`,
    "whereType.string": (p: { kind: string; field: string }) =>
      `The field ${p.field} of ${p.kind} is compared with a text.`,
    "whereType.number": (p: { kind: string; field: string }) =>
      `The field ${p.field} of ${p.kind} is compared with a number.`,
    "whereType.boolean": (p: { kind: string; field: string }) =>
      `The field ${p.field} of ${p.kind} is compared with true or false.`,
    "whereType.ref": (p: { kind: string; field: string }) =>
      `The field ${p.field} of ${p.kind} is compared with the id of a row, a text or a number.`,
    notItsSource: (p: { kind: string; source: string }) =>
      `The data source ${p.source} reads no rows of ${p.kind}.`,
    rowsLimit: (p: { max: number }, f: Formatters) =>
      `How many rows to give is a whole number, from 1 to ${f.number(p.max)}.`,
    unknownStore: (p: { owner: string }) => `The plugin ${p.owner} keeps no store.`,
    /** A bug of the plugin: every kind it reads or writes is declared first. */
    undeclaredKind: (p: { owner: string; kind: string }) =>
      `${p.owner} did not declare the kind ${p.kind} in its store.`,
    /** A bug of the plugin: every data source it reads is declared first. */
    undeclaredSource: (p: { owner: string; source: string }) =>
      `${p.owner} did not declare the data source ${p.source} in its store.`,
    /** A bug of the plugin: every channel it opens is declared first. */
    undeclaredChannel: (p: { owner: string; channel: string }) =>
      `${p.owner} did not declare the channel ${p.channel} in its store.`,
    /** A bug of the plugin: a query is narrowed by the fields its kind declares. */
    undeclaredField: (p: { owner: string; kind: string; field: string }) =>
      `${p.owner} did not declare the field ${p.field} of ${p.kind} in its store.`,
    /** A bug of the plugin: a value read on demand is declared, and given its reader, first. */
    undeclaredLazy: (p: { owner: string; kind: string; field: string }) =>
      `${p.owner} did not declare ${p.field} as a value of ${p.kind} read on demand, or gave it no reader.`,
    /** A bug of the plugin, told on the data source whose read gave the batch. */
    "batch.kind": (p: { owner: string; source: string; kind: string }) =>
      `${p.owner} gave rows of ${p.kind} at the top of a read of ${p.source}, which does not list that kind.`,
    "batch.child": (p: { owner: string; kind: string; parent: string }) =>
      `${p.owner} gave rows of ${p.kind} under a row of ${p.parent}, which does not own that kind.`,
    "batch.kept": (p: { owner: string; kind: string; id: string }) =>
      `${p.owner} kept the row ${p.id} of ${p.kind}, which its data source does not hold: only a row it holds can be kept.`,
    "declaration.unreadable":
      "Its store is not declared as one is: kinds and data sources, each by its name.",
    "declaration.name": (p: { name: string }) =>
      `“${p.name}” cannot name a kind, a data source or a channel: a lower-case letter, then lower-case letters, digits or _, 40 characters at most.`,
    "declaration.fieldName": (p: { kind: string; name: string }) =>
      `“${p.name}” cannot name a field of ${p.kind}, nor a value read on demand: a lower-case letter, then letters, digits or _, 40 characters at most.`,
    "declaration.unknownRef": (p: { kind: string; field: string; ref: string }) =>
      `The field ${p.field} of ${p.kind} refers to ${p.ref}, which is not a kind of the store.`,
    "declaration.owners": (p: { kind: string }) =>
      `${p.kind} has more than one owner: a kind is owned by one kind at most.`,
    "declaration.ownerOwned": (p: { kind: string; owner: string }) =>
      `${p.kind} is owned by ${p.owner}, which is owned too: ownership has one level.`,
    "declaration.unknownIndex": (p: { kind: string; name: string }) =>
      `The index ${p.name} of ${p.kind} is not one of its fields.`,
    "declaration.identity": (p: { kind: string; name: string }) =>
      `The key or the label ${p.name} of ${p.kind} is not one of its fields that hold a text or a number.`,
    "declaration.lazyIsField": (p: { kind: string; name: string }) =>
      `${p.name} is a field of ${p.kind} already: a value read on demand takes another name.`,
    "declaration.unknownSourceKind": (p: { source: string; kind: string }) =>
      `The data source ${p.source} lists ${p.kind}, which is not a kind of the store.`,
    "declaration.ownedSourceKind": (p: { source: string; kind: string; owner: string }) =>
      `The data source ${p.source} lists ${p.kind}, which ${p.owner} owns: its rows come under their owners.`,
    "declaration.unknownChannelSource": (p: { channel: string; source: string }) =>
      `The channel ${p.channel} speaks for ${p.source}, which is not a data source of the store.`,
  },
})

/**
 * What an instance the service limits says of itself: "Rate limited · next read in 2 minutes",
 * or "…next read soon" within the minute (or past due, while it waits for its turn).
 */
export const limitedTextOf = (nextAt: number | null, now: number, f: Formatters): Text =>
  nextAt === null || nextAt - now < 60_000
    ? StoreMessages.text("source.limitedSoon")
    : StoreMessages.text("source.limitedNext", { in: f.relativeTime(nextAt, now) })
