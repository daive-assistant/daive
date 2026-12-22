import { useAtom, useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import type { Text } from "../contracts/index.ts"
import { SdkWebMessages } from "./messages.ts"

/** A JSON Schema I am writing by hand, and what the draft said when I started it. */
export interface UnreadSchema {
  readonly text: string
  /** As `saidBy` says it: no longer what the draft says, it changed from elsewhere since. */
  readonly from: string
}

/**
 * The JSON Schemas I am writing by hand that were not taken yet, by where they are
 * (`<owner>:inputs`): none of it is in the draft it is for, so it is kept here, across the tabs
 * and pages of this window and a reload of it, until it is taken or I drop it.
 */
type Unread = Readonly<Record<string, UnreadSchema>>

const STORED = "daive.unread-schemas"

const isUnread = (value: unknown): value is UnreadSchema =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Partial<UnreadSchema>).text === "string" &&
  typeof (value as Partial<UnreadSchema>).from === "string"

const stored = (): Unread => {
  try {
    const read: unknown = JSON.parse(sessionStorage.getItem(STORED) ?? "{}")
    if (typeof read !== "object" || read === null) return {}
    return Object.fromEntries(
      Object.entries(read).filter((one): one is [string, UnreadSchema] => isUnread(one[1])),
    )
  } catch {
    return {}
  }
}

const unreadAtom = Atom.make<Unread>(stored()).pipe(Atom.keepAlive)

const store = (next: Unread): Unread => {
  try {
    sessionStorage.setItem(STORED, JSON.stringify(next))
  } catch {
    // Kept in this page only: a full or refused storage loses it at a reload.
  }
  return next
}

/** The text at `place` that was not taken, and how to change it (`null`: taken, or dropped). */
export const useUnreadSchema = (
  place: string,
): readonly [UnreadSchema | null, (unread: UnreadSchema | null) => void] => {
  const [all, set] = useAtom(unreadAtom)
  return [
    Object.hasOwn(all, place) ? (all[place] ?? null) : null,
    (unread) =>
      set((now) => {
        const { [place]: _before, ...others } = now
        if (unread === null && !Object.hasOwn(now, place)) return now
        return store(unread === null ? others : { ...others, [place]: unread })
      }),
  ]
}

/**
 * Why what is edited at `places` cannot be saved now: something there is written by hand and was
 * not taken (it does not read yet, or waits for my answer), and a save would leave it out. `null`
 * when nothing is.
 */
export const useUnreadProblem = (places: ReadonlyArray<string>): Text | null => {
  const all = useAtomValue(unreadAtom)
  return places.some((place) => Object.hasOwn(all, place))
    ? SdkWebMessages.text("specs.unreadBlocks")
    : null
}

/** Drops every such text of `owner` (`<owner>:…`), with the draft they were for. */
export const useDropUnread = (): ((owner: string) => void) => {
  const [, set] = useAtom(unreadAtom)
  return (owner) =>
    set((now) => {
      const kept = Object.entries(now).filter(([place]) => !place.startsWith(`${owner}:`))
      return kept.length === Object.keys(now).length ? now : store(Object.fromEntries(kept))
    })
}
