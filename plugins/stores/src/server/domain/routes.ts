import { StoresPlugin } from "../../shared/plugin.ts"

const ROOT = `/p/${StoresPlugin.id}`

/** The list of a store's items. */
export const storeRoute = (store: string): string => `${ROOT}/s/${store}`

/** The page of an item. */
export const itemRoute = (store: string, id: string): string => `${storeRoute(store)}/i/${id}`

const ITEM_REFERENCE = /^(?:.*\/p\/stores\/s\/)?([a-z][a-z0-9_]*)\/(?:i\/)?([a-z0-9]+)\/?$/

/** The item a text names: the address of its page, or `<store>/<id>`. */
export const itemOfReference = (
  text: string,
): { readonly store: string; readonly id: string } | null => {
  const [, store, id] = ITEM_REFERENCE.exec(text.trim()) ?? []
  return store === undefined || id === undefined ? null : { store, id }
}
