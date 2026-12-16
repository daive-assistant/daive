import { useT, useText } from "@daive/sdk/i18n/react"
import type { PaletteGroup, CommandPaletteItem as RowItem } from "@daive/sdk/ui"
import { type Contributed, navigate, type PaletteItem, type PaletteProvider } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useMemo } from "react"
import { ShellMessages } from "../messages.ts"
import { type Entry, entry } from "./entries.ts"
import { marksIn, rankResults } from "./model/rank.ts"

/** What a searcher found: the groups it shows and the entries behind them. */
export interface Found {
  readonly groups: ReadonlyArray<PaletteGroup>
  readonly entries: ReadonlyArray<Entry>
}

/** Hands what a searcher found to the palette, and takes it back when it unmounts. */
export type Report = (id: string, found: Found | null) => void

/** How many rows a group shows before "See the N results". */
export const CAP = 5

/**
 * The row a searched entry becomes: its label's matches marked, and its second line's too (the
 * workspace "api" of a session found by "api").
 */
export const rowOf = (found: Entry, ranges: RowItem["ranges"], query = ""): RowItem => ({
  id: found.id,
  label: found.label,
  ranges,
  icon: found.icon,
  leading: found.leading,
  detail: found.detail,
  detailRanges: typeof found.detail === "string" ? marksIn(found.detail, query) : undefined,
  meta: found.meta,
  shortcut: found.shortcut,
  onSelect: found.run,
})

/** Rows in the given order (the provider ranked them); the query only marks the matches. */
const markedRows = (entries: ReadonlyArray<Entry>, query: string): ReadonlyArray<RowItem> => {
  const ranked = new Map(
    rankResults(entries, (one) => one.texts, query).map(({ item, ranges }) => [item.id, ranges]),
  )
  return entries.map((one) => rowOf(one, ranked.get(one.id)?.[0] ?? [], query))
}

const useReport = (id: string, found: Found, report: Report) => {
  useEffect(() => report(id, found), [id, found, report])
  useEffect(() => () => report(id, null), [id, report])
}

/** A plugin's provider (`defineWebPlugin({ palette })`), searched on its own atom. */
export const ProviderSearch = ({
  contributed,
  query,
  close,
  report,
}: {
  readonly contributed: Contributed<PaletteProvider>
  readonly query: string
  readonly close: () => void
  readonly report: Report
}) => {
  const t = useT(ShellMessages)
  const text = useText()
  const provider = contributed.value
  // One atom per query: unmounting the previous one interrupts its search.
  const atom = useMemo(() => provider.search(query), [provider, query])
  const result = useAtomValue(atom)
  const id = `plugin:${contributed.plugin}:${provider.id}`
  const heading = text(provider.group)
  const found = useMemo((): Found => {
    if (!AsyncResult.isSuccess(result)) {
      const state = AsyncResult.isFailure(result)
        ? { error: t("providerFailed", { group: heading }) }
        : ("loading" as const)
      return { groups: [{ id, heading, items: [], state }], entries: [] }
    }
    const entries = result.value.slice(0, CAP).map((item: PaletteItem) =>
      entry(
        {
          id: `${id}:${item.key}`,
          label: typeof item.title === "string" ? item.title : text(item.title),
          icon: item.icon ?? provider.icon,
          detail:
            item.meta === undefined
              ? undefined
              : typeof item.meta === "string"
                ? item.meta
                : text(item.meta),
          // Its group names its kind; "Recent" names it by its group.
          kind: heading,
          href: item.href,
          run: () => {
            close()
            if (item.run !== undefined) item.run()
            else if (item.href !== undefined) navigate(item.href)
          },
        },
        item.keywords ?? [],
      ),
    )
    return { groups: [{ id, heading, items: markedRows(entries, query) }], entries }
  }, [result, id, heading, provider, query, text, t, close])
  useReport(id, found, report)
  return null
}
