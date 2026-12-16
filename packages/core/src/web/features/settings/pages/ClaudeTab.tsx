import { type ClaudeSettingsView, pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { AsyncContent, Banner, EmptyState, ListSkeleton, SearchField } from "@daive/sdk/ui"
import { loadableOf, type QueryCodec, usePageContext, useRouteQuery } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  Braces,
  Brain,
  FileBraces,
  type LucideIcon,
  MessagesSquare,
  Search,
  ShieldCheck,
  SquareTerminal,
  Variable,
  Webhook,
  Wrench,
} from "lucide-react"
import { useEffect, useState } from "react"
import { EnvSection } from "../components/claude/EnvSection.tsx"
import { HooksSection } from "../components/claude/HooksSection.tsx"
import { JsonSection } from "../components/claude/JsonSection.tsx"
import { useClaudeLabels } from "../components/claude/labels.ts"
import { ClaudeWebMessages } from "../components/claude/messages.ts"
import { OtherKeysSection } from "../components/claude/OtherKeysSection.tsx"
import { PermissionsSection } from "../components/claude/PermissionsSection.tsx"
import { SettingGroup, SettingGroups } from "../components/claude/SettingGroups.tsx"
import type { Saved } from "../components/claude/useClaudeSave.ts"
import { FileNote } from "../components/FileNote.tsx"
import { SettingsFrame } from "../components/SettingsFrame.tsx"
import type { SettingsMenuGroup } from "../components/SettingsMenu.tsx"
import { claudeSettingsAtom } from "../data/claudeSettings.ts"
import {
  isSection,
  matchesSearch,
  otherKeysOf,
  SECTIONS,
  SETTINGS,
  type SectionId,
} from "../model/claudeCatalog.ts"
import { hookCount } from "../model/claudeHooks.ts"
import { permissionsOf } from "../model/claudeSettings.ts"

const SECTION_ICONS: Readonly<Record<SectionId, LucideIcon>> = {
  model: Brain,
  permissions: ShieldCheck,
  hooks: Webhook,
  env: Variable,
  interface: SquareTerminal,
  conversation: MessagesSquare,
  tools: Wrench,
  other: Braces,
  json: FileBraces,
}

/** The section shown, in the address (`?section=hooks`), so that a link reopens it. */
const sectionCodec: QueryCodec<SectionId> = {
  decode: (params) => {
    const section = params.get("section") ?? ""
    return isSection(section) ? section : "model"
  },
  encode: (section) => (section === "model" ? "" : `?section=${section}`),
}

/** What a section holds, beside its name: rules, hooks, variables, keys. */
const countOf = (section: SectionId, saved: Saved): number | null => {
  const document = saved.document
  switch (section) {
    case "permissions": {
      const permissions = permissionsOf(document)
      return permissions.allow.length + permissions.ask.length + permissions.deny.length
    }
    case "hooks":
      return hookCount(document)
    case "env": {
      const env = document.env
      const shown = typeof env === "object" && env !== null && !Array.isArray(env)
      return (shown ? Object.keys(env).length : 0) + saved.hidden.length
    }
    case "other":
      return otherKeysOf(document).length
    default:
      return null
  }
}

/** Every setting whose title, help or key holds the words, by section. */
const SearchResults = ({ saved, query }: { readonly saved: Saved; readonly query: string }) => {
  const t = useT(ClaudeWebMessages)
  const labels = useClaudeLabels()
  const found = SETTINGS.filter((setting) =>
    matchesSearch(query, labels.title(setting), labels.help(setting), setting.path.join(".")),
  )
  if (found.length === 0)
    return (
      <EmptyState framed size="section" icon={Search} description={t("searchNone", { query })} />
    )
  return (
    <div className="flex flex-col gap-6">
      <p role="status" className="text-small text-secondary">
        {t("searchResults", { n: found.length })}
      </p>
      {SECTIONS.map((section) => (
        <SettingGroup
          key={section}
          saved={saved}
          title={t(`sec_${section}`)}
          settings={found.filter((setting) => setting.section === section)}
        />
      ))}
    </div>
  )
}

/** A section: its title, what it is about, its rows. */
const SectionView = ({
  section,
  saved,
  onSection,
}: {
  readonly section: SectionId
  readonly saved: Saved
  readonly onSection: (section: SectionId) => void
}) => {
  const t = useT(ClaudeWebMessages)
  return (
    <section aria-labelledby="claude-section" className="flex min-w-0 flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h3 id="claude-section" className="text-title font-semibold text-primary">
          {t(`sec_${section}`)}
        </h3>
        <p className="max-w-prose text-body text-secondary">{t(`sec_${section}Intro`)}</p>
      </header>
      {section === "permissions" ? (
        <PermissionsSection saved={saved} />
      ) : section === "hooks" ? (
        <HooksSection saved={saved} />
      ) : section === "env" ? (
        <EnvSection saved={saved} />
      ) : section === "other" ? (
        <OtherKeysSection saved={saved} onJson={() => onSection("json")} />
      ) : section === "json" ? (
        <JsonSection saved={saved} />
      ) : (
        <SettingGroups saved={saved} settings={SETTINGS.filter((one) => one.section === section)} />
      )}
    </section>
  )
}

/** The saved file, once read and not broken. */
const savedOf = (view: ClaudeSettingsView): Saved | null =>
  view.state._tag === "Broken"
    ? null
    : view.state._tag === "Present"
      ? { document: view.state.document, hidden: view.state.hidden, revision: view.state.revision }
      : { document: {}, hidden: [], revision: null }

/** The page once the file is read: broken, or the section shown, or what the search finds. */
const ClaudeView = ({
  view,
  section,
  query,
  onSection,
}: {
  readonly view: ClaudeSettingsView
  readonly section: SectionId
  readonly query: string
  readonly onSection: (section: SectionId) => void
}) => {
  const t = useT(ClaudeWebMessages)
  const state = view.state
  const saved = savedOf(view)
  if (state._tag === "Broken" || saved === null) {
    return (
      <div className="flex flex-col gap-4">
        <FileNote label={t("file")} path={view.path} />
        <Banner tone="danger">
          {state._tag === "Broken" && state.line !== null
            ? t("brokenAt", { line: state.line })
            : t("broken")}
        </Banner>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-6">
      <FileNote
        label={t("file")}
        path={view.path}
        note={state._tag === "Missing" ? t("missing") : undefined}
      />
      {query.trim() === "" ? (
        <SectionView key={section} section={section} saved={saved} onSection={onSection} />
      ) : (
        <SearchResults saved={saved} query={query} />
      )}
    </div>
  )
}

/**
 * `#/settings/claude`: Claude Code's user `settings.json`, which every session loads, in
 * sections: the model, the permissions and their rules, the hooks, the environment, the terminal,
 * the conversation, the tools, the keys no section shows, and the whole file as JSON. Every row
 * saves at once; the variables of `env` and the JSON with their bar. The secret values of `env` never
 * reach this page.
 */
const ClaudeTab = () => {
  usePageContext({
    owner: "core",
    kind: "page",
    fields: { page: pageField.technical("settings.claude") },
  })
  const t = useT(ClaudeWebMessages)
  const settings = useAtomValue(claudeSettingsAtom)
  const [section, setSection] = useRouteQuery(sectionCodec)
  const [query, setQuery] = useState("")
  // Another section in the address (a link, back): the search gives way to it.
  useEffect(() => setQuery(""), [section])
  const go = (next: SectionId) => setSection(() => next, { replace: false })
  const read = AsyncResult.isSuccess(settings) ? settings.value : null
  const saved = read === null ? null : savedOf(read)
  // The sections, under the page's entry in the menu; their counts once the file is read. A
  // broken file has none to show.
  const menu: ReadonlyArray<SettingsMenuGroup> | undefined =
    read !== null && saved === null
      ? undefined
      : [
          {
            key: "sections",
            items: SECTIONS.map((one) => ({
              key: one,
              label: t(`sec_${one}`),
              icon: SECTION_ICONS[one],
              count: saved === null ? null : countOf(one, saved),
              current: query.trim() === "" && one === section,
              onSelect: () => {
                setQuery("")
                go(one)
              },
            })),
          },
        ]
  return (
    <SettingsFrame
      title={t("title")}
      description={t("intro")}
      menu={menu}
      actions={
        menu === undefined ? undefined : (
          <SearchField
            size="sm"
            placeholder={t("search")}
            value={query}
            onChange={setQuery}
            className="w-64"
          />
        )
      }
    >
      <AsyncContent
        state={loadableOf(settings)}
        skeleton={<ListSkeleton rows={6} />}
        errorTitle={t("readFailed")}
      >
        {(view) => <ClaudeView view={view} section={section} query={query} onSection={go} />}
      </AsyncContent>
    </SettingsFrame>
  )
}

export default ClaudeTab
