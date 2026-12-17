import { useT } from "@daive/sdk/i18n/react"
import { CodeBlock, IconButton, SearchField, SkeletonText } from "@daive/sdk/ui"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  Box,
  Braces,
  ChevronRight,
  Info,
  Package,
  PanelRightClose,
  ShieldAlert,
  SquareFunction,
  Type,
} from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { ScriptMessages } from "../../../messages.ts"
import type { ScriptTypeLibrary } from "../../../shared/rpcs.ts"
import { CORE_SCRIPT_MODULE, scriptModuleOf } from "../../../shared/script.ts"
import { scriptModulesAtom } from "../../data/scripts.ts"
import {
  countOf,
  type LibraryEntry,
  type LibraryGroup,
  type LibraryOutline,
  outlineOf,
  searchOutline,
  summaryOf,
} from "../../model/library.ts"

/** The modules a script imports by `daive:<id>`: what the explorer lists. */
const MODULE = /^daive:([a-z0-9][a-z0-9-]*)$/

const CORE = scriptModuleOf(CORE_SCRIPT_MODULE)

/** `daive:gitlab` and `postReview`: the key of a function that writes. */
const writeKey = (specifier: string, name: string) => `${specifier}#${name}`

export interface FunctionsExplorerProps {
  /** The modules as `ListScriptTypes` gives them; `null` while they load. */
  readonly libraries: ReadonlyArray<ScriptTypeLibrary> | null
  readonly failed: boolean
  /** A click on a function: its call goes at the caret, with its import. */
  readonly onInsert: (entry: LibraryEntry, specifier: string) => void
  readonly onClose: () => void
}

/**
 * "Functions": what the script can call, module › object › function, searchable. Each row is its
 * call (a click inserts it at the caret, with its import when the file has none), its signature,
 * and the first sentence of its doc; "i" unfolds the rest (parameters, an example). A plugin's
 * function that writes says that it asks me first. Read from the modules' own sources, as the
 * code editor completes them.
 */
export const FunctionsExplorer = ({
  libraries,
  failed,
  onInsert,
  onClose,
}: FunctionsExplorerProps) => {
  const t = useT(ScriptMessages)
  const [query, setQuery] = useState("")
  const modules = useAtomValue(scriptModulesAtom)
  const writes = useMemo(
    () =>
      new Set(
        AsyncResult.isSuccess(modules)
          ? modules.value.flatMap((module) =>
              module.functions
                .filter((one) => one.writes)
                .map((one) => writeKey(module.specifier, one.name)),
            )
          : [],
      ),
    [modules],
  )
  const outlines = useMemo(
    () =>
      (libraries ?? [])
        .filter((one) => MODULE.test(one.specifier))
        .map((one) => outlineOf(one.specifier, one.content))
        // The core first, then the others by name.
        .toSorted((a, b) =>
          a.specifier === CORE
            ? -1
            : b.specifier === CORE
              ? 1
              : a.specifier.localeCompare(b.specifier),
        ),
    [libraries],
  )
  const shown = useMemo(
    () =>
      outlines.map((outline) => searchOutline(outline, query)).filter((one) => countOf(one) > 0),
    [outlines, query],
  )
  const total = outlines.reduce((n, one) => n + countOf(one), 0)
  const searching = query.trim() !== ""
  const writesOf = (specifier: string, entry: LibraryEntry) =>
    entry.owner === null && writes.has(writeKey(specifier, entry.name))

  return (
    <aside
      aria-label={t("functions.title")}
      className="flex h-full min-h-0 w-full flex-col border-l border-subtle bg-surface"
    >
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-subtle pr-1.5 pl-3">
        <SquareFunction aria-hidden className="size-3.5 text-accent" />
        <h2 className="font-medium text-primary text-small">{t("functions.title")}</h2>
        {libraries === null ? null : (
          <span className="text-caption text-tertiary tabular-nums">
            {t("functions.count", { count: total })}
          </span>
        )}
        <IconButton
          icon={PanelRightClose}
          label={t("functions.hide")}
          size="sm"
          className="ml-auto"
          onClick={onClose}
        />
      </div>
      <div className="shrink-0 px-2.5 pt-2.5 pb-2">
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder={t("functions.searchPlaceholder")}
          aria-label={t("functions.search")}
          size="sm"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-3">
        {failed ? (
          <p className="px-2 py-3 text-danger text-small">{t("functions.failed")}</p>
        ) : libraries === null ? (
          <div className="px-2 py-2">
            <SkeletonText lines={6} />
          </div>
        ) : shown.length === 0 ? (
          <p className="px-2 py-6 text-center text-small text-tertiary">{t("functions.empty")}</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {shown.map((outline) => (
              <ModuleNode
                key={outline.specifier}
                outline={outline}
                searching={searching}
                onInsert={onInsert}
                writes={writesOf}
              />
            ))}
          </ul>
        )}
      </div>
      <p className="shrink-0 border-t border-subtle px-3 py-2 text-caption text-tertiary">
        {t("functions.hint")}
      </p>
    </aside>
  )
}

type Writes = (specifier: string, entry: LibraryEntry) => boolean

/** A row that folds what is under it. */
const Fold = ({
  label,
  icon,
  count,
  defaultOpen,
  forced,
  depth,
  children,
}: {
  readonly label: ReactNode
  readonly icon: ReactNode
  readonly count: number
  readonly defaultOpen: boolean
  /** Held open (a search shows everything it found). */
  readonly forced: boolean
  readonly depth: number
  readonly children: ReactNode
}) => {
  const [open, setOpen] = useState(defaultOpen)
  const shown = forced || open
  return (
    <li>
      <div className="flex items-center rounded-md hover:bg-hover">
        <button
          type="button"
          aria-expanded={shown}
          onClick={() => setOpen(!shown)}
          style={{ paddingLeft: `${4 + depth * 12}px` }}
          className="flex h-7 min-w-0 flex-1 items-center gap-1.5 pr-1 text-left focus-visible:outline-2 focus-visible:outline-focus"
        >
          <ChevronRight
            aria-hidden
            className={`size-3.5 shrink-0 text-tertiary transition-transform duration-fast ${shown ? "rotate-90" : ""}`}
          />
          {icon}
          <span className="min-w-0 truncate">{label}</span>
          <span className="ml-auto pl-1 text-caption text-tertiary tabular-nums">{count}</span>
        </button>
      </div>
      {shown ? <ul className="flex flex-col gap-px">{children}</ul> : null}
    </li>
  )
}

const ModuleNode = ({
  outline,
  searching,
  onInsert,
  writes,
}: {
  readonly outline: LibraryOutline
  readonly searching: boolean
  readonly onInsert: FunctionsExplorerProps["onInsert"]
  readonly writes: Writes
}) => (
  <Fold
    depth={0}
    defaultOpen={outline.specifier === CORE}
    forced={searching}
    count={countOf(outline)}
    icon={<Package aria-hidden className="size-3.5 shrink-0 text-accent" />}
    label={
      <span className="font-medium font-mono text-mono-sm text-primary">{outline.specifier}</span>
    }
  >
    {outline.groups.map((group) =>
      group.kind === "functions" ? (
        group.entries.map((entry) => (
          <EntryRow
            key={`${group.name}.${entry.name}`}
            entry={entry}
            specifier={outline.specifier}
            depth={1}
            onInsert={onInsert}
            writes={writes(outline.specifier, entry)}
          />
        ))
      ) : (
        <GroupNode
          key={`${group.kind}.${group.name}`}
          group={group}
          specifier={outline.specifier}
          forced={searching}
          onInsert={onInsert}
          writes={writes}
        />
      ),
    )}
  </Fold>
)

const GROUP_ICONS = {
  namespace: Braces,
  class: Box,
  types: Type,
  functions: SquareFunction,
} as const

const GroupNode = ({
  group,
  specifier,
  forced,
  onInsert,
  writes,
}: {
  readonly group: LibraryGroup
  readonly specifier: string
  readonly forced: boolean
  readonly onInsert: FunctionsExplorerProps["onInsert"]
  readonly writes: Writes
}) => {
  const t = useT(ScriptMessages)
  const Icon = GROUP_ICONS[group.kind]
  const label =
    group.kind === "types" ? (
      <span className="text-secondary text-small">{t("functions.types")}</span>
    ) : group.kind === "class" ? (
      <span className="font-mono text-mono-sm text-primary">
        {group.name}
        <span className="ml-1.5 font-sans text-caption text-tertiary">{t("functions.object")}</span>
      </span>
    ) : (
      <span className="font-mono text-mono-sm text-primary">{group.name}</span>
    )
  return (
    <Fold
      depth={1}
      defaultOpen={false}
      forced={forced}
      count={group.entries.length}
      icon={<Icon aria-hidden className="size-3.5 shrink-0 text-tertiary" />}
      label={label}
    >
      {group.entries.map((entry) => (
        <EntryRow
          key={entry.name}
          entry={entry}
          specifier={specifier}
          depth={2}
          onInsert={onInsert}
          writes={writes(specifier, entry)}
        />
      ))}
    </Fold>
  )
}

/** The parameters of a call as the row shows them: their names, `?` for the optional ones. */
const shortParameters = (entry: LibraryEntry): string =>
  entry.kind === "function" || entry.kind === "method"
    ? `(${entry.parameters.map((one) => `${one.name}${one.optional ? "?" : ""}`).join(", ")})`
    : ""

const EntryRow = ({
  entry,
  specifier,
  depth,
  onInsert,
  writes,
}: {
  readonly entry: LibraryEntry
  readonly specifier: string
  readonly depth: number
  readonly onInsert: FunctionsExplorerProps["onInsert"]
  /** It writes: a call asks me first, unless the script declares it and I approved the folder. */
  readonly writes: boolean
}) => {
  const t = useT(ScriptMessages)
  const [details, setDetails] = useState(false)
  const summary = summaryOf(entry.doc.text)
  const qualified = entry.owner === null ? entry.name : `${entry.owner}.${entry.name}`
  return (
    <li className={details ? "rounded-md bg-sunken/60" : undefined}>
      <div className="group flex items-start rounded-md hover:bg-hover">
        <button
          type="button"
          onClick={() => onInsert(entry, specifier)}
          title={t("functions.insert", { name: qualified })}
          style={{ paddingLeft: `${8 + depth * 12}px` }}
          className="flex min-w-0 flex-1 flex-col gap-0.5 py-1 pr-1 text-left focus-visible:outline-2 focus-visible:outline-focus"
        >
          <span className="flex min-w-0 items-baseline gap-1 font-mono text-mono-sm">
            {entry.async ? <span className="shrink-0 text-code-keyword">await</span> : null}
            <span
              className={
                entry.kind === "type"
                  ? "truncate text-code-type"
                  : entry.kind === "property" || entry.kind === "value"
                    ? "truncate text-primary"
                    : "truncate text-code-function"
              }
            >
              {entry.name}
            </span>
            <span className="truncate text-tertiary">{shortParameters(entry)}</span>
            {entry.doc.deprecated ? (
              <span className="shrink-0 font-sans text-caption text-warning">
                {t("functions.deprecated")}
              </span>
            ) : null}
            {writes ? (
              <span
                title={t("functions.writesHelp")}
                className="flex shrink-0 items-center gap-0.5 font-sans text-caption text-waiting"
              >
                <ShieldAlert aria-hidden className="size-3" />
                {t("functions.writes")}
              </span>
            ) : null}
          </span>
          {summary === "" ? null : (
            <span className="line-clamp-1 text-caption text-tertiary">{summary}</span>
          )}
        </button>
        <IconButton
          icon={Info}
          size="sm"
          label={t("functions.more", { name: qualified })}
          pressed={details}
          onClick={() => setDetails(!details)}
          className={details ? "" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}
        />
      </div>
      {details ? <EntryDetails entry={entry} depth={depth} writes={writes} /> : null}
    </li>
  )
}

const EntryDetails = ({
  entry,
  depth,
  writes,
}: {
  readonly entry: LibraryEntry
  readonly depth: number
  readonly writes: boolean
}) => {
  const t = useT(ScriptMessages)
  const params = Object.entries(entry.doc.params)
  return (
    <div
      style={{ paddingLeft: `${8 + depth * 12}px` }}
      className="flex flex-col gap-2 pt-0.5 pr-2 pb-2.5"
    >
      <code className="block rounded-md border border-subtle bg-raised px-2 py-1.5 font-mono text-[11.5px] leading-[17px] break-words whitespace-pre-wrap text-primary">
        {entry.signature}
      </code>
      {writes ? <p className="text-small text-secondary">{t("functions.writesHelp")}</p> : null}
      {entry.doc.text === "" ? null : (
        <p className="text-small whitespace-pre-line text-secondary">{entry.doc.text}</p>
      )}
      {params.length === 0 ? null : (
        <div className="flex flex-col gap-1">
          <span className="font-medium text-caption text-tertiary uppercase tracking-wide">
            {t("functions.params")}
          </span>
          <ul className="flex flex-col gap-0.5">
            {params.map(([name, text]) => (
              <li key={name} className="text-small text-secondary">
                <code className="font-mono text-mono-sm text-primary">{name}</code> {text}
              </li>
            ))}
          </ul>
        </div>
      )}
      {entry.doc.examples.map((example, index) => (
        <div key={index} className="flex flex-col gap-1">
          <span className="font-medium text-caption text-tertiary uppercase tracking-wide">
            {t("functions.example")}
          </span>
          <CodeBlock code={example} language="ts" bare wrap />
        </div>
      ))}
    </div>
  )
}
