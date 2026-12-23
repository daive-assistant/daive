import { pluginClient, watchAtom } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"
import { Browser } from "../../shared/index.ts"

/** The client of the plugin's RPCs, on its own WebSocket. */
export const BrowserClient = pluginClient(Browser)

/** What the panel of a session shows. */
export const browserAtom = Atom.family((session: string) =>
  watchAtom(BrowserClient, "WatchBrowser", { session }),
)

/** The latest picture of its page: followed only while one looks. */
export const frameAtom = Atom.family((session: string) =>
  watchAtom(BrowserClient, "WatchFrames", { session }),
)

/** The page as Claude reads it. The key is `<session>\n<url>`, so that another page reads again. */
export const textAtom = Atom.family((key: string) =>
  BrowserClient.query("ReadAsText", { session: key.slice(0, key.indexOf("\n")) }),
)

export const openAddressAtom = BrowserClient.mutation("OpenAddress")

export const stopAtom = BrowserClient.mutation("StopBrowser")

export const takeAtom = BrowserClient.mutation("TakeHand")

export const giveAtom = BrowserClient.mutation("GiveHand")

export const inputAtom = BrowserClient.mutation("SendInput")

export const goToAtom = BrowserClient.mutation("GoTo")

export const dialogAtom = BrowserClient.mutation("AnswerDialog")
