/**
 * What the shop and the fake browser say to each other. The sandbox's side of the names the fake
 * keeps in `runtime/fakes/page.ts`, which it may not import: the fake runs alone, on Node.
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
  readonly requests?: ReadonlyArray<{
    readonly method: string
    readonly url: string
    readonly status: number
  }>
}

export const PAGE_TYPE = "application/vnd.daive.page+json"
export const HOST_HEADER = "x-theatre-host"
export const THEATRE_FILE = ".daive-theatre.json"
