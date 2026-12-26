import type { Value } from "@daive/sdk/contracts"
import { DaiveClient, watchAtom } from "@daive/sdk/web"
import { Effect } from "effect"
import { Atom } from "effect/reactivity"

/**
 * What each thing of mine may do (`WatchPermissions`), read while the page is open: the server
 * reads the files behind it only then.
 */
export const permissionsAtom = watchAtom(DaiveClient, "WatchPermissions", undefined)

/*
 * One atom per line of the page (its key), never `DaiveClient.mutation`, one for the whole app: a
 * call made again cuts the one before it, and I may change a line while another is being saved.
 */

export interface PermissionsChange {
  readonly owner: string
  readonly book: string
  readonly holder: string
  readonly digest: string
  readonly values: Readonly<Record<string, string>>
}

/** Permissions of one holder, as I set them. */
export const setPermissionsAtom = Atom.family((_holder: string) =>
  DaiveClient.runtime.fn<PermissionsChange>()((change) =>
    Effect.flatMap(DaiveClient, (client) => client("SetPermissions", change)),
  ),
)

export interface SettingChange {
  readonly plugin: string
  readonly values: Readonly<Record<string, Value>>
}

/** A setting of a plugin, as I set it. */
export const setSettingAtom = Atom.family((_setting: string) =>
  DaiveClient.runtime.fn<SettingChange>()((change) =>
    Effect.flatMap(DaiveClient, (client) => client("SetPluginSettings", change)),
  ),
)

/** A rule asks me first again: takes a yes back, so it needs no sight. */
export const askFirstAtom = Atom.family((_rule: string) =>
  DaiveClient.runtime.fn<{ readonly owner: string; readonly rule: string }>()((rule) =>
    Effect.flatMap(DaiveClient, (client) => client("AskFirst", rule)),
  ),
)
