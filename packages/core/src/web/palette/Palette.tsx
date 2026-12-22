import { useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  CommandPalette,
  DaiveLoader,
  type PaletteGroup,
  type CommandPaletteItem as RowItem,
} from "@daive/sdk/ui"
import { navigate, type PaletteOpening, paletteAtom, useSlots } from "@daive/sdk/web"
import { useAtom } from "@effect/atom-react"
import { History } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react"
import { useFailingServices } from "../features/sync/index.ts"
import { ShellMessages } from "../messages.ts"
import type { Entry } from "./entries.ts"
import { capResults, modeOf, type PaletteMode, rankResults } from "./model/rank.ts"
import { RECENT_KEY, type Recent, readRecents, searchNotes, withRecent } from "./model/recent.ts"
import { CAP, type Found, ProviderSearch, ReferenceSearch, rowOf } from "./searchers.tsx"
import { usePaletteEntries } from "./usePaletteEntries.ts"

/** How long the palette waits after a keystroke before asking the plugins. */
const DEBOUNCE_MS = 150

const useDebounced = (value: string, ms: number): string => {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

/** A group of entries searched by `query`, capped unless expanded; all of them without a query. */
const searched = (
  id: string,
  heading: ReactNode,
  entries: ReadonlyArray<Entry>,
  query: string,
  options: { readonly expanded: boolean; readonly expand: (id: string) => void },
): PaletteGroup => {
  const rows: ReadonlyArray<RowItem> =
    query === ""
      ? entries.map((one) => rowOf(one, []))
      : rankResults(entries, (one) => one.texts, query).map(({ item, ranges }) =>
          rowOf(item, ranges[0] ?? [], query),
        )
  const { shown, hidden } = capResults(rows, CAP, options.expanded)
  return {
    id,
    heading,
    items: shown,
    ...(hidden > 0 ? { more: { count: rows.length, onShow: () => options.expand(id) } } : {}),
  }
}

const storedRecents = (): ReadonlyArray<Recent> => {
  try {
    return readRecents(window.localStorage.getItem(RECENT_KEY))
  } catch {
    return []
  }
}

const storeRecents = (recents: ReadonlyArray<Recent>) => {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(recents))
  } catch {
    // A browser that keeps nothing: "Recent" stays empty.
  }
}

const plainOf = (node: ReactNode): string | null =>
  typeof node === "string" && node !== "" ? node : null

const modeOfOpening = (opening: PaletteOpening): PaletteMode =>
  opening === "commands" ? "commands" : "all"

/** What the palette shows while it is open. */
const PaletteDialog = ({
  opening,
  onClose,
}: {
  readonly opening: PaletteOpening
  readonly onClose: () => void
}) => {
  const t = useT(ShellMessages)
  const f = useFormatters()
  const { palette: providers } = useSlots()
  const failing = useFailingServices()
  const [recents, setRecents] = useState(storedRecents)
  const entries = usePaletteEntries(onClose)
  const [mode, setMode] = useState<PaletteMode>(modeOfOpening(opening))
  const [query, setQuery] = useState("")
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [found, setFound] = useState<ReadonlyMap<string, Found>>(new Map())
  const text = query.trim()
  const debounced = useDebounced(text, DEBOUNCE_MS)

  const expand = useCallback((id: string) => setExpanded((all) => new Set([...all, id])), [])
  const report = useCallback((id: string, next: Found | null) => {
    setFound((all) => {
      if (next === null && !all.has(id)) return all
      const updated = new Map(all)
      if (next === null) updated.delete(id)
      else updated.set(id, next)
      return updated
    })
  }, [])

  const onQueryChange = (next: string) => {
    if (mode === "all" && next.startsWith(">")) {
      const read = modeOf(next)
      setMode(read.mode)
      setQuery(read.text)
    } else {
      setQuery(next)
    }
    setExpanded(new Set())
  }

  const searching = mode === "all" && debounced !== ""
  const options = (id: string) => ({ expanded: expanded.has(id), expand })
  const all = { expanded: true, expand }
  const groups: ReadonlyArray<PaletteGroup> =
    mode === "commands"
      ? [
          searched("commands", t("groupCommands"), entries.commands, text, all),
          searched("actions", t("groupActions"), entries.actions, text, all),
        ]
      : text === ""
        ? [
            {
              id: "recent",
              heading: t("groupRecent"),
              items: recents.map(
                (one): RowItem => ({
                  id: `recent:${one.id}`,
                  label: one.label,
                  icon: History,
                  detail: one.detail ?? undefined,
                  // Mixed kinds: here alone a row says its kind, in one short word.
                  meta: one.meta ?? undefined,
                  onSelect: () => {
                    onClose()
                    navigate(one.href)
                  },
                }),
              ),
            },
            searched("create", t("groupCreate"), entries.create, "", options("create")),
          ]
        : [
            searched("pages", t("groupPages"), entries.pages, text, options("pages")),
            searched("sessions", t("groupSessions"), entries.sessions, text, options("sessions")),
            searched(
              "workspaces",
              t("groupWorkspaces"),
              entries.workspaces,
              text,
              options("workspaces"),
            ),
            ...[...found.values()].flatMap((one) => one.groups),
            searched("actions", t("groupActions"), entries.actions, text, options("actions")),
            searched("commands", t("groupCommands"), entries.commands, text, options("commands")),
          ]

  // What I open from a place-row (a page, a session, a workspace) joins "Recent".
  const places = useMemo(() => {
    const every = [
      ...entries.pages,
      ...entries.sessions,
      ...entries.workspaces,
      ...[...found.values()].flatMap((one) => one.entries),
    ]
    return new Map(every.flatMap((one) => (one.href === undefined ? [] : [[one.id, one] as const])))
  }, [entries, found])
  const remembered: ReadonlyArray<PaletteGroup> = groups.map((group) => ({
    ...group,
    items: group.items.map((item) => {
      const place = places.get(item.id)
      if (place?.href === undefined) return item
      const href = place.href
      return {
        ...item,
        onSelect: () => {
          const next = withRecent(recents, {
            id: item.id,
            label: item.label,
            detail: plainOf(place.detail),
            meta: place.kind ?? plainOf(place.meta),
            href,
          })
          setRecents(next)
          storeRecents(next)
          item.onSelect()
        },
      }
    }),
  }))

  // The footer's notes: what is still searched, what did not answer (a group, or a service whose
  // data sources fail now: what it gives may be missing or old).
  const notes = searchNotes([
    ...(searching ? failing.map((name) => ({ heading: name, state: "failed" as const })) : []),
    ...groups.flatMap((group) =>
      typeof group.heading === "string"
        ? [
            {
              heading: group.heading,
              state:
                group.state === "loading"
                  ? ("loading" as const)
                  : typeof group.state === "object"
                    ? ("failed" as const)
                    : ("ready" as const),
            },
          ]
        : [],
    ),
  ])

  return (
    <>
      {searching ? <ReferenceSearch query={debounced} close={onClose} report={report} /> : null}
      {searching
        ? providers
            .filter(({ value }) => debounced.length >= (value.minQuery ?? 1))
            .map((contributed) => (
              <ProviderSearch
                key={`${contributed.plugin}:${contributed.value.id}`}
                contributed={contributed}
                query={debounced}
                close={onClose}
                report={report}
              />
            ))
        : null}
      <CommandPalette
        open
        onOpenChange={(open) => {
          if (!open) onClose()
        }}
        query={query}
        onQueryChange={onQueryChange}
        groups={remembered}
        notes={
          notes === null ? undefined : (
            <>
              {notes.searching.length === 0 ? null : (
                <span className="inline-flex items-center gap-1 text-secondary">
                  <DaiveLoader aria-hidden className="size-3 motion-safe:animate-rock" />
                  {t("paletteSearchingIn", { groups: f.list(notes.searching) })}
                </span>
              )}
              {notes.failed.length === 0 ? null : (
                <span className="text-waiting">
                  {t("paletteNoAnswer", { groups: f.list(notes.failed) })}
                </span>
              )}
            </>
          )
        }
        placeholder={mode === "commands" ? t("placeholderCommands") : t("palettePlaceholder")}
        prefix={
          mode === "all" ? undefined : { label: t("prefixCommands"), onClear: () => setMode("all") }
        }
        emptyHint={mode === "commands" ? t("commandsHint") : t("paletteHint")}
        idle={t("paletteIdle")}
      />
    </>
  )
}

/** The command palette, mounted once by the shell; its state starts over at each opening. */
export const Palette = () => {
  const [opening, setOpening] = useAtom(paletteAtom)
  const close = useCallback(() => setOpening(null), [setOpening])
  return opening === null ? null : <PaletteDialog opening={opening} onClose={close} />
}
