/**
 * A page as the sandbox's shop serves it to the fake browser, and as the fake reads it back: the
 * same screen as the HTML, as a tree. Types only.
 */

export interface PageNode {
  readonly role: string
  readonly name: string
  /** What a field or a list holds. */
  readonly value?: string
  /** A link's address. */
  readonly href?: string
  /** What a button sends: `POST <post>` with what the fields hold, by their `field` names. */
  readonly post?: string
  readonly field?: string
}

export interface PageTree {
  readonly title: string
  readonly nodes: ReadonlyArray<PageNode>
  /** A page that may change under the reader: asked for again before each batch. */
  readonly live?: boolean
  /** A box that opens with the page and blocks it. */
  readonly dialog?: { readonly type: "alert" | "confirm" | "prompt"; readonly message: string }
  readonly console?: ReadonlyArray<{ readonly type: string; readonly text: string }>
  readonly errors?: ReadonlyArray<string>
  readonly requests?: ReadonlyArray<{
    readonly method: string
    readonly url: string
    readonly status: number
  }>
}

export const PAGE_TYPE = "application/vnd.daive.page+json"
/** The host a theatre page is asked for, the shop serving them all. */
export const HOST_HEADER = "x-theatre-host"
/** The hosts the fake browser serves without the network, beside this machine's own addresses. */
export const THEATRE_HOSTS: ReadonlyArray<string> = ["shop.example.com", "docs.example.org"]
/** Where the sandbox's seed says the shop listens, under the `HOME` of its processes. */
export const THEATRE_FILE = ".daive-theatre.json"
