import {
  Archive,
  BookOpen,
  GitMerge,
  MessagesSquare,
  Moon,
  Pencil,
  Play,
  Plus,
  Settings,
  Trash2,
} from "lucide-react"
import { useState } from "react"
import {
  Button,
  CommandPalette,
  ConfirmDialog,
  type PaletteGroup,
  rankOptions,
  Section,
  type ShortcutGroup,
  ShortcutSheet,
} from "../../src/ui/index.ts"
import { useT } from "../../src/ui/internal/i18n.tsx"
import { MoreGalleryMessages } from "./messages.ts"

const OPEN =
  typeof location === "undefined" ? null : new URLSearchParams(location.search).get("open")
const QUERY = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("q")

/** CommandPalette, ShortcutSheet, ConfirmDialog. */
export const PaletteSection = () => {
  const t = useT(MoreGalleryMessages)
  const [paletteOpen, setPaletteOpen] = useState(OPEN === "palette" || OPEN === "actions")
  const [shortcutsOpen, setShortcutsOpen] = useState(OPEN === "shortcuts")
  const [confirmOpen, setConfirmOpen] = useState(OPEN === "confirm")
  const [query, setQuery] = useState(QUERY ?? "")
  const [actionsOf, setActionsOf] = useState<string | null>(OPEN === "actions" ? t("mr1") : null)
  const commandsMode = query.startsWith(">")
  const search = commandsMode ? query.slice(1).trimStart() : query

  const sessions = rankOptions(
    [
      { id: "s1", label: t("mr1"), detail: "api · feat/login-redirect" },
      { id: "s2", label: t("mr2"), detail: "web · feat/pipeline-pagination" },
      { id: "s3", label: t("mr3"), detail: "docs · main" },
    ],
    search,
  )
  const commands = rankOptions(
    [
      { id: "new", label: t("newSession"), icon: Plus, shortcut: "Mod+N" },
      { id: "settings", label: t("openSettings"), icon: Settings, shortcut: "Mod+," },
      { id: "theme", label: t("toggleTheme"), icon: Moon },
    ],
    search,
  )
  const groups: ReadonlyArray<PaletteGroup> =
    actionsOf !== null
      ? [
          {
            id: "actions",
            heading: t("actionsOf"),
            items: [
              {
                id: "resume",
                label: t("resume"),
                icon: Play,
                shortcut: "Mod+Enter",
                onSelect: () => setPaletteOpen(false),
              },
              { id: "rename", label: t("rename"), icon: Pencil, onSelect: () => {} },
              { id: "archive", label: t("archive"), icon: Archive, onSelect: () => {} },
              { id: "delete", label: t("delete"), icon: Trash2, onSelect: () => {} },
            ],
          },
        ]
      : commandsMode
        ? [
            {
              id: "commands",
              heading: t("commandsGroup"),
              items: commands.map(({ option, ranges }) => ({
                ...option,
                ranges,
                onSelect: () => setPaletteOpen(false),
              })),
            },
          ]
        : [
            {
              id: "sessions",
              heading: t("sessionsGroup"),
              items: sessions.map(({ option, ranges }) => ({
                ...option,
                ranges,
                icon: MessagesSquare,
                meta: t("session"),
                hasActions: true,
                onSelect: () => setPaletteOpen(false),
              })),
              more: search === "" ? { count: 23, onShow: () => {} } : undefined,
            },
            {
              id: "mrs",
              heading: t("mrsGroup"),
              items: sessions.slice(0, 2).map(({ option, ranges }) => ({
                ...option,
                id: `mr-${option.id}`,
                ranges,
                icon: GitMerge,
                meta: t("mr"),
                detail: "team/api!42",
                onSelect: () => {},
              })),
              state: search === "" ? "loading" : "ready",
            },
            {
              id: "commands",
              heading: t("commandsGroup"),
              items: commands.map(({ option, ranges }) => ({
                ...option,
                ranges,
                onSelect: () => setPaletteOpen(false),
              })),
            },
            { id: "docs", heading: t("docsGroup"), items: [], state: { error: t("docsFailed") } },
          ]

  const shortcuts: ReadonlyArray<ShortcutGroup> = [
    {
      id: "nav",
      title: t("navigation"),
      shortcuts: [
        { id: "palette", label: t("openPalette"), keys: "Mod+K" },
        { id: "sessions", label: t("goSessions"), keys: ["g", "s"] },
        { id: "notifications", label: t("goNotifications"), keys: ["g", "n"] },
        { id: "search", label: t("search"), keys: "/" },
        { id: "help", label: t("showShortcuts"), keys: "?" },
      ],
    },
    {
      id: "lists",
      title: { literal: t("sessionKeys") },
      shortcuts: [
        { id: "next", label: t("nextItem"), keys: "j" },
        { id: "previous", label: t("previousItem"), keys: "k" },
        { id: "new", label: t("newSession"), keys: "Mod+N" },
      ],
    },
    {
      id: "composer",
      title: t("session"),
      shortcuts: [
        { id: "send", label: t("send"), keys: "Mod+Enter" },
        { id: "interrupt", label: t("interrupt"), keys: "Escape" },
      ],
    },
  ]

  return (
    <Section title={t("palette")}>
      <div className="flex flex-wrap items-center gap-2">
        <Button icon={BookOpen} shortcut="Mod+K" onClick={() => setPaletteOpen(true)}>
          {t("openPalette")}
        </Button>
        <Button shortcut="?" onClick={() => setShortcutsOpen(true)}>
          {t("openShortcuts")}
        </Button>
        <Button variant="danger" icon={Trash2} onClick={() => setConfirmOpen(true)}>
          {t("openConfirm")}
        </Button>
      </div>
      <CommandPalette
        open={paletteOpen}
        onOpenChange={(next) => {
          setPaletteOpen(next)
          if (!next) {
            setActionsOf(null)
            setQuery("")
          }
        }}
        query={commandsMode ? search : query}
        onQueryChange={(next) => setQuery(commandsMode ? `>${next}` : next)}
        groups={groups}
        prefix={
          commandsMode ? { label: t("commandsGroup"), onClear: () => setQuery("") } : undefined
        }
        trail={actionsOf ?? undefined}
        onBack={() => setActionsOf(null)}
        onActions={(item) => {
          setActionsOf(item.label)
          setQuery("")
        }}
        emptyHint={t("emptyHint")}
      />
      <ShortcutSheet open={shortcutsOpen} onOpenChange={setShortcutsOpen} groups={shortcuts} />
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t("confirmTitle")}
        body={t("confirmBody")}
        confirmLabel={t("delete")}
        tone="danger"
        onConfirm={() => new Promise((resolve) => setTimeout(resolve, 600))}
      />
    </Section>
  )
}
