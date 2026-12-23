import type { ChannelStatus, DataSourceStatus, StoreInfo } from "@daive/sdk/contracts"

/** One plugin's channels and the instances of its data sources, as Settings › Data sources lists them. */
export interface SourceGroup {
  readonly owner: string
  /** The plugin's name, its id until its name is known. */
  readonly name: string
  readonly channels: ReadonlyArray<ChannelStatus>
  readonly sources: ReadonlyArray<DataSourceStatus>
}

/**
 * The instances grouped by the plugin that reads them, the plugins in the order of their names,
 * the instances of each in the order the server gives them, those of one source together. Its
 * channels come with them: a plugin that has one is there even while it reads nothing.
 */
export const sourceGroups = (
  sources: ReadonlyArray<DataSourceStatus>,
  names: ReadonlyMap<string, string>,
  channels: ReadonlyArray<ChannelStatus> = [],
): ReadonlyArray<SourceGroup> => {
  const owners: Array<string> = []
  for (const { owner } of [...sources, ...channels]) if (!owners.includes(owner)) owners.push(owner)
  const nameOf = (owner: string) => names.get(owner) ?? owner
  return owners
    .map((owner) => {
      const mine = sources.filter((source) => source.owner === owner)
      const order: Array<string> = []
      for (const source of mine) if (!order.includes(source.source)) order.push(source.source)
      return {
        owner,
        name: nameOf(owner),
        channels: channels.filter((channel) => channel.owner === owner),
        sources: order.flatMap((name) => mine.filter((source) => source.source === name)),
      }
    })
    .toSorted((a, b) => a.name.localeCompare(b.name))
}

/**
 * Whether an instance's key is worth showing beside its source's label: when its source has more
 * than one instance, the key is what tells them apart.
 */
export const showsKey = (
  source: Pick<DataSourceStatus, "owner" | "source">,
  sources: ReadonlyArray<Pick<DataSourceStatus, "owner" | "source">>,
): boolean =>
  sources.filter((one) => one.owner === source.owner && one.source === source.source).length > 1

/** What an instance's line says of its reads, before its words. */
export type ReadState =
  | { readonly _tag: "Failing"; readonly since: number }
  | { readonly _tag: "Limited"; readonly nextAt: number | null }
  | { readonly _tag: "Reading" }
  | { readonly _tag: "Never" }
  | { readonly _tag: "Read"; readonly at: number }

export const readStateOf = (source: DataSourceStatus, now: number): ReadState =>
  source.state === "failing"
    ? { _tag: "Failing", since: source.failingSince ?? now }
    : source.state === "limited"
      ? { _tag: "Limited", nextAt: source.nextAt }
      : source.state === "reading"
        ? { _tag: "Reading" }
        : source.readAt === null
          ? { _tag: "Never" }
          : { _tag: "Read", at: source.readAt }

/** The stores, each with its plugin's name and its rows in all, in the order of the names. */
export const storeRows = (
  stores: ReadonlyArray<StoreInfo>,
  names: ReadonlyMap<string, string>,
): ReadonlyArray<StoreInfo & { readonly name: string; readonly rows: number }> =>
  stores
    .map((store) => ({
      ...store,
      name: names.get(store.owner) ?? store.owner,
      rows: store.kinds.reduce((sum, kind) => sum + kind.rows, 0),
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name))
