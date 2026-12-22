/**
 * Every component in its variants and states, on one page: the visual reference of the design
 * system. Run it alone with `pnpm --filter @daive/sdk gallery`; the app may
 * mount it at `#/dev/components` in development.
 */
import {
  Archive,
  Ban,
  Bell,
  BookOpen,
  Circle,
  CircleCheck,
  CircleDashed,
  CirclePause,
  CircleX,
  Copy,
  Ellipsis,
  FilePen,
  FolderGit2,
  GitBranch,
  GitMerge,
  Hand,
  MessagesSquare,
  Moon,
  OctagonPause,
  PanelRight,
  Play,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  Zap,
} from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { Markdown } from "../src/ui/content/index.ts"
import {
  AsyncContent,
  Badge,
  Banner,
  Button,
  Card,
  Checkbox,
  Chip,
  CodeBlock,
  CopyButton,
  CountBadge,
  DaiveLoader,
  Dialog,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  Kbd,
  KeyCombo,
  List,
  Loadable,
  Menu,
  Page,
  PageHeader,
  PageNotFound,
  Popover,
  RelativeTime,
  Row,
  Section,
  SegmentedControl,
  Select,
  Skeleton,
  SkeletonHeader,
  SkeletonRow,
  SkeletonText,
  Spinner,
  StatusBadge,
  StatusDot,
  Switch,
  TabPanel,
  Tabs,
  Textarea,
  Toaster,
  Tooltip,
  TooltipProvider,
  toast,
} from "../src/ui/index.ts"
import { useT } from "../src/ui/internal/i18n.tsx"
import { GalleryMessages } from "./messages.ts"
import { SAMPLE_CODE, SAMPLE_ERROR, SAMPLE_MARKDOWN } from "./samples.ts"
import { ChartsSection } from "./sections/Charts.tsx"
import { DataSection } from "./sections/Data.tsx"
import { FlowSection } from "./sections/Flow.tsx"
import { FormsSection } from "./sections/Forms.tsx"
import { FrameSection } from "./sections/Frame.tsx"
import { GraphSection } from "./sections/Graph.tsx"
import { DiffSection, LayoutSection } from "./sections/Layout.tsx"
import { PaletteSection } from "./sections/Palette.tsx"
import { PickersSection } from "./sections/Pickers.tsx"
import { PiecesSection } from "./sections/Pieces.tsx"
import { V0Section } from "./sections/V0.tsx"
import { WizardSection } from "./sections/Wizard.tsx"

type T = ReturnType<typeof useT<"components.gallery", (typeof GalleryMessages.messages)["en"]>>

const NOW = Date.now()

/** `?open=dialog|dirty|menu|popover|toast`: opens an overlay at load, for screenshots. */
const OPEN =
  typeof location === "undefined" ? null : new URLSearchParams(location.search).get("open")
const MINUTE = 60_000

/** `?only=forms,diff`: only these sections, for screenshots of a part of the gallery. */
const ONLY =
  typeof location === "undefined"
    ? null
    : (new URLSearchParams(location.search).get("only")?.split(",") ?? null)
const shown = (section: string) => ONLY === null || ONLY.includes(section)

export const Gallery = () => {
  const t = useT(GalleryMessages)
  return (
    <TooltipProvider>
      <Page
        header={
          <PageHeader
            title={t("title")}
            documentTitle={t("title")}
            description={t("description")}
            actions={<Switches t={t} />}
          />
        }
      >
        {shown("v0") ? <V0Section /> : null}
        {shown("tokens") ? <Tokens t={t} /> : null}
        {shown("typography") ? <Typography t={t} /> : null}
        {shown("buttons") ? <Buttons t={t} /> : null}
        {shown("fields") ? <Fields t={t} /> : null}
        {shown("choices") ? <Choices t={t} /> : null}
        {shown("pickers") ? <PickersSection /> : null}
        {shown("forms") ? <FormsSection /> : null}
        {shown("wizard") ? <WizardSection /> : null}
        {shown("badges") ? <Badges t={t} /> : null}
        {shown("data") ? <DataSection /> : null}
        {shown("charts") ? <ChartsSection /> : null}
        {shown("overlays") ? <Overlays t={t} /> : null}
        {shown("palette") ? <PaletteSection /> : null}
        {shown("feedback") ? <Feedback t={t} /> : null}
        {shown("states") ? <States t={t} /> : null}
        {shown("lists") ? <Lists t={t} /> : null}
        {shown("frame") ? <FrameSection /> : null}
        {shown("layout") ? <LayoutSection /> : null}
        {shown("content") ? <Content t={t} /> : null}
        {shown("diff") ? <DiffSection /> : null}
        {shown("flow") ? <FlowSection /> : null}
        {shown("graph") ? <GraphSection /> : null}
        {shown("pieces") ? <PiecesSection /> : null}
      </Page>
      <Toaster />
    </TooltipProvider>
  )
}

/** The theme, as the app's preferences would set them. */
const Switches = ({ t }: { readonly t: T }) => {
  const [theme, setTheme] = useState<"light" | "dark">(
    typeof document !== "undefined" && document.documentElement.dataset.theme === "dark"
      ? "dark"
      : "light",
  )
  return (
    <SegmentedControl
      aria-label={t("theme")}
      size="sm"
      value={theme}
      onChange={(next) => {
        document.documentElement.dataset.theme = next
        setTheme(next)
      }}
      options={[
        { value: "light", label: t("light"), icon: Sun, iconOnly: true },
        { value: "dark", label: t("dark"), icon: Moon, iconOnly: true },
      ]}
    />
  )
}

const Demo = ({ label, children }: { readonly label?: string; readonly children: ReactNode }) => (
  <div className="flex flex-col gap-2">
    {label === undefined ? null : <span className="text-caption text-tertiary">{label}</span>}
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>
)

const SWATCHES: ReadonlyArray<readonly [string, string]> = [
  ["canvas", "bg-canvas"],
  ["surface", "bg-surface"],
  ["raised", "bg-raised"],
  ["overlay", "bg-overlay"],
  ["sunken", "bg-sunken"],
  ["hover", "bg-hover"],
  ["selected", "bg-selected"],
  ["primary", "bg-primary"],
  ["accent", "bg-accent"],
  ["accent-soft", "bg-accent-soft"],
  ["neutral", "bg-neutral-soft"],
  ["working", "bg-working-soft"],
  ["waiting", "bg-waiting-soft"],
  ["success", "bg-success-soft"],
  ["danger", "bg-danger-soft"],
  ["info", "bg-info-soft"],
  ["violet", "bg-tint-violet"],
  ["sky", "bg-tint-sky"],
  ["emerald", "bg-tint-emerald"],
  ["amber", "bg-tint-amber"],
  ["rose", "bg-tint-rose"],
  ["fuchsia", "bg-tint-fuchsia"],
  ["indigo", "bg-tint-indigo"],
  ["blue", "bg-tint-blue"],
  ["teal", "bg-tint-teal"],
  ["orange", "bg-tint-orange"],
  ["red", "bg-tint-red"],
  ["pink", "bg-tint-pink"],
  ["zinc", "bg-tint-zinc"],
]

const Tokens = ({ t }: { readonly t: T }) => (
  <Section title={t("tokens")}>
    <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-3">
      {SWATCHES.map(([name, bg]) => (
        <div key={name} className="flex flex-col gap-1.5">
          <span className={`h-12 rounded-lg border border-subtle ${bg}`} />
          <span className="font-mono text-mono-sm text-secondary">{name}</span>
        </div>
      ))}
    </div>
    <div className="flex flex-wrap gap-4 text-body">
      <span className="text-primary">text-primary</span>
      <span className="text-secondary">text-secondary</span>
      <span className="text-tertiary">text-tertiary</span>
      <span className="text-disabled">text-disabled</span>
      <span className="text-neutral">neutral</span>
      <span className="text-working">working</span>
      <span className="text-waiting">waiting</span>
      <span className="text-success">success</span>
      <span className="text-danger">danger</span>
    </div>
  </Section>
)

const Typography = ({ t }: { readonly t: T }) => (
  <Section title={t("typography")}>
    <div className="flex flex-col gap-2">
      <span className="text-display-lg">{t("title")}</span>
      <span className="text-display">{t("sessions")}</span>
      <span className="text-display-sm">{t("rowFix")}</span>
      <span className="text-title font-medium">{t("dialogTitle")}</span>
      <span className="text-heading font-medium">{t("overview")}</span>
      <span className="text-body">{t("emptyBody")}</span>
      <span className="text-small text-secondary">{t("notifyHelp")}</span>
      <span className="text-caption text-tertiary">{t("newBadge")}</span>
      <span className="font-mono text-mono">team/api!42 · feat/login-redirect</span>
    </div>
  </Section>
)

const Buttons = ({ t }: { readonly t: T }) => (
  <Section title={t("buttons")}>
    {(["sm", "md", "lg"] as const).map((size) => (
      <Demo key={size} label={size}>
        <Button size={size} variant="primary" icon={Play} shortcut="Mod+Enter">
          {t("launch")}
        </Button>
        <Button size={size}>{t("edit")}</Button>
        <Button size={size} variant="ghost" icon={Archive}>
          {t("archive")}
        </Button>
        <Button size={size} variant="danger" icon={Trash2}>
          {t("delete")}
        </Button>
        <Button size={size} variant="danger-solid">
          {t("delete")}
        </Button>
        <Button size={size} variant="link" href="#/docs">
          {t("readDocs")}
        </Button>
      </Demo>
    ))}
    <Demo label="states">
      <Button variant="primary" pending>
        {t("launch")}
      </Button>
      <Button variant="primary" disabledReason={t("needsWorkspace")} icon={Play}>
        {t("launch")}
      </Button>
      <Button disabledReason={t("needsWorkspace")}>{t("save")}</Button>
      <Button disabled>{t("cancel")}</Button>
      <Button variant="secondary" icon={Plus} iconEnd={Zap}>
        {t("newSession")}
      </Button>
    </Demo>
    <Demo label="IconButton">
      <IconButton icon={Ellipsis} label={t("more")} />
      <IconButton icon={Settings} label={t("general")} variant="secondary" />
      <IconButton icon={PanelRight} label={t("changes")} pressed />
      <IconButton icon={Bell} label={t("notifications")} shortcut="G N" />
      <IconButton icon={Trash2} label={t("delete")} disabledReason={t("readOnlyReason")} />
      <IconButton icon={Play} label={t("launch")} variant="primary" size="lg" />
      <IconButton icon={Copy} label={t("copyPath")} size="sm" pending />
      <CopyButton value="team/api!42" />
    </Demo>
  </Section>
)

const Fields = ({ t }: { readonly t: T }) => {
  const [text, setText] = useState("")
  const [branch, setBranch] = useState("feat/login redirect")
  return (
    <Section title={t("fields")}>
      <div className="grid max-w-[640px] gap-3">
        <Input
          aria-label={t("search")}
          placeholder={t("searchPlaceholder")}
          leading={<Search aria-hidden />}
          trailing={<KeyCombo keys="/" />}
        />
        <Input
          aria-label={t("branch")}
          value={branch}
          onChange={(e) => setBranch(e.target.value)}
          invalid
        />
        <span className="-mt-2 text-small text-danger">{t("branchInvalid")}</span>
        <Input aria-label={t("branch")} defaultValue="main" state="reading" size="sm" />
        <Input aria-label={t("branch")} defaultValue="main" disabled size="lg" />
        <Textarea
          aria-label={t("instructions")}
          placeholder={t("instructionsPlaceholder")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          autosize={{ minRows: 2, maxRows: 8 }}
        />
        <Textarea aria-label={t("instructions")} defaultValue={SAMPLE_CODE} mono rows={4} />
      </div>
    </Section>
  )
}

const Choices = ({ t }: { readonly t: T }) => {
  const [autonomy, setAutonomy] = useState<"ask" | "auto" | "plan" | null>("ask")
  const [checked, setChecked] = useState(true)
  const [on, setOn] = useState(true)
  const [filter, setFilter] = useState<"all" | "waiting" | "running">("all")
  const [tab, setTab] = useState("overview")
  const [vertical, setVertical] = useState("general")
  return (
    <Section title={t("choices")}>
      <Demo label="Select">
        <Select
          aria-label={t("autonomy")}
          value={autonomy}
          onChange={setAutonomy}
          className="w-56"
          options={[
            { value: "ask", label: t("askMe"), icon: Hand },
            { value: "auto", label: t("auto"), icon: Zap, disabledReason: t("autoDisabled") },
            { value: "plan", label: t("planFirst"), icon: BookOpen, description: t("dialogBody") },
          ]}
        />
        <Select
          aria-label={t("autonomy")}
          value={null}
          placeholder={t("autonomy")}
          onChange={setAutonomy}
          size="sm"
          options={[
            { value: "ask", label: t("askMe"), group: t("general") },
            { value: "plan", label: t("planFirst"), group: t("plugins") },
          ]}
        />
      </Demo>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-3">
          <Checkbox checked={checked} onChange={setChecked} label={t("keepWorktree")} />
          <Checkbox
            checked="indeterminate"
            onChange={() => {}}
            label={t("all")}
            description={t("notifyHelp")}
          />
          <Checkbox
            checked={false}
            onChange={() => {}}
            label={t("readOnly")}
            disabledReason={t("readOnlyReason")}
          />
        </div>
        <div className="flex flex-col gap-3">
          <Switch
            checked={on}
            onChange={setOn}
            label={t("notifyMe")}
            description={t("notifyHelp")}
          />
          <Switch checked={false} onChange={() => {}} label={t("readOnly")} pending />
          <Switch
            checked
            onChange={() => {}}
            label={t("readOnly")}
            disabledReason={t("readOnlyReason")}
          />
        </div>
      </div>
      <Demo label="SegmentedControl">
        <SegmentedControl
          aria-label={t("sessions")}
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: t("all"), count: 12 },
            { value: "waiting", label: t("waiting"), count: 3, icon: Hand },
            { value: "running", label: t("running"), count: 2 },
          ]}
        />
      </Demo>
      <Tabs
        aria-label={t("sessions")}
        value={tab}
        onChange={setTab}
        items={[
          { value: "overview", label: t("overview") },
          { value: "changes", label: t("changes"), count: 4 },
          { value: "runs", label: t("runs"), icon: Play },
        ]}
      >
        <TabPanel value="overview">
          <p className="text-body text-secondary">{t("emptyBody")}</p>
        </TabPanel>
        <TabPanel value="changes">
          <p className="text-body text-secondary">{t("cardBody")}</p>
        </TabPanel>
        <TabPanel value="runs">
          <p className="text-body text-secondary">{t("emptyInline")}</p>
        </TabPanel>
      </Tabs>
      <Tabs
        aria-label={t("general")}
        orientation="vertical"
        value={vertical}
        onChange={setVertical}
        items={[
          { value: "general", label: t("general"), icon: Settings },
          { value: "notifications", label: t("notifications"), icon: Bell },
          { value: "plugins", label: t("plugins"), icon: Zap },
        ]}
      >
        <TabPanel value="general">
          <p className="text-body text-secondary">{t("general")}</p>
        </TabPanel>
        <TabPanel value="notifications">
          <p className="text-body text-secondary">{t("notifyHelp")}</p>
        </TabPanel>
        <TabPanel value="plugins">
          <p className="text-body text-secondary">{t("plugins")}</p>
        </TabPanel>
      </Tabs>
    </Section>
  )
}

const Badges = ({ t }: { readonly t: T }) => (
  <Section title={t("badges")}>
    {(["soft", "outline", "solid"] as const).map((variant) => (
      <Demo key={variant} label={variant}>
        {(["neutral", "working", "waiting", "success", "danger", "accent"] as const).map((tone) => (
          <Badge key={tone} tone={tone} variant={variant}>
            {tone === "accent" ? t("newBadge") : tone}
          </Badge>
        ))}
      </Demo>
    ))}
    <Demo label="StatusBadge">
      <StatusBadge tone="neutral" icon={CircleDashed} label={t("statusNew")} />
      <StatusBadge tone="working" icon={DaiveLoader} label={t("statusWorking")} spinning />
      <StatusBadge tone="waiting" icon={Hand} label={t("statusWaiting")} />
      <StatusBadge tone="neutral" icon={Circle} label={t("statusIdle")} />
      <StatusBadge tone="danger" icon={CircleX} label={t("statusFailed")} />
      <StatusBadge tone="success" icon={CircleCheck} label={t("statusSucceeded")} />
      <StatusBadge tone="waiting" icon={CirclePause} label={t("statusInterrupted")} />
      <StatusBadge tone="waiting" icon={OctagonPause} label="OK" hint={t("verdictHint")} />
      <StatusBadge tone="working" icon={DaiveLoader} label={t("statusWorking")} spinning iconOnly />
      <StatusBadge tone="neutral" icon={Ban} label={t("statusIdle")} iconOnly />
    </Demo>
    <Demo label="CountBadge · StatusDot · Kbd">
      <CountBadge count={3} label={t("waitingCount", { n: 3 })} tone="accent" />
      <CountBadge count={12} label={t("waitingCount", { n: 12 })} tone="waiting" />
      <CountBadge count={240} label={t("waitingCount", { n: 240 })} />
      <StatusDot tone="working" label={t("statusWorking")} pulse />
      <StatusDot tone="waiting" label={t("statusWaiting")} />
      <StatusDot tone="danger" label={t("statusFailed")} size={6} />
      <Kbd>K</Kbd>
      <KeyCombo keys="Mod+K" />
      <KeyCombo keys="Mod+Shift+Enter" />
      <KeyCombo keys="Shift+?" />
    </Demo>
    <Demo label="Chip">
      <Chip icon={GitMerge} mono href="#/p/mr" dot="success">
        team/api!42
      </Chip>
      <Chip icon={GitBranch} mono>
        feat/login-redirect
      </Chip>
      <Chip icon={FolderGit2} tint="stone">
        api
      </Chip>
      <Chip icon={MessagesSquare} tint="aqua">
        session
      </Chip>
      <Chip icon={FilePen} tint="lilac">
        script
      </Chip>
      <Chip icon={Zap} tint="lime">
        agent
      </Chip>
      <Chip tone="waiting">{t("waiting")}</Chip>
      <Chip onRemove={() => {}}>main</Chip>
    </Demo>
  </Section>
)

const Overlays = ({ t }: { readonly t: T }) => {
  const [open, setOpen] = useState(OPEN === "dialog")
  const [dirtyOpen, setDirtyOpen] = useState(OPEN === "dirty")
  const [draft, setDraft] = useState(OPEN === "dirty" ? t("instructionsPlaceholder") : "")
  const [menuOpen, setMenuOpen] = useState(OPEN === "menu")
  const [popoverOpen, setPopoverOpen] = useState(OPEN === "popover")
  useEffect(() => {
    if (OPEN !== "toast") return
    toast({ title: t("toastNeutral"), action: { label: t("undo"), onClick: () => {} } })
    toast({ tone: "danger", title: t("toastDanger"), href: "#/" })
    toast({ tone: "success", title: t("toastSuccess") })
  }, [t])
  const [sort, setSort] = useState<"recent" | "oldest">("recent")
  return (
    <Section title={t("overlays")}>
      <Demo>
        <Button onClick={() => setOpen(true)}>{t("openDialog")}</Button>
        <Button onClick={() => setDirtyOpen(true)}>{t("openDirtyDialog")}</Button>
        <Menu
          open={menuOpen}
          onOpenChange={setMenuOpen}
          trigger={<IconButton icon={Ellipsis} label={t("openMenu")} variant="secondary" />}
          items={[
            { key: "copy", label: t("copyPath"), icon: Copy, shortcut: "Mod+Shift+C" },
            { key: "open", label: t("openInEditor"), icon: FilePen, description: t("notifyHelp") },
            {
              key: "move",
              label: t("moveTo"),
              icon: FolderGit2,
              items: [
                { key: "api", label: "api" },
                { key: "web", label: "web" },
              ],
            },
            { type: "separator", key: "s1" },
            { type: "label", key: "sort", label: t("sortBy") },
            {
              key: "recent",
              label: t("recent"),
              checked: sort === "recent",
              onSelect: () => setSort("recent"),
            },
            {
              key: "oldest",
              label: t("oldest"),
              checked: sort === "oldest",
              onSelect: () => setSort("oldest"),
            },
            { type: "separator", key: "s2" },
            {
              key: "archive",
              label: t("archive"),
              icon: Archive,
              disabledReason: t("readOnlyReason"),
            },
            { key: "delete", label: t("delete"), icon: Trash2, tone: "danger" },
          ]}
        />
        <Popover
          open={popoverOpen}
          onOpenChange={setPopoverOpen}
          trigger={<Button variant="ghost">{t("popover")}</Button>}
          className="w-72 p-4"
        >
          <p className="text-body text-secondary">{t("popoverBody")}</p>
        </Popover>
        <Tooltip content={t("tooltipText")} shortcut="Mod+K">
          <Button variant="ghost">{t("tooltipTrigger")}</Button>
        </Tooltip>
      </Demo>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t("dialogTitle")}
        description={t("dialogBody")}
        size="sm"
        footer={
          <>
            <Button onClick={() => setOpen(false)}>{t("cancel")}</Button>
            <Button variant="danger-solid" onClick={() => setOpen(false)}>
              {t("delete")}
            </Button>
          </>
        }
      />
      <Dialog
        open={dirtyOpen}
        onOpenChange={(next) => {
          setDirtyOpen(next)
          if (!next) setDraft("")
        }}
        title={t("newSession")}
        dirty={draft !== ""}
        footerStatus={t("dialogMissing")}
        footer={
          <>
            <Button onClick={() => setDirtyOpen(false)}>{t("cancel")}</Button>
            <Button variant="primary" icon={Play} disabledReason={t("needsWorkspace")}>
              {t("launch")}
            </Button>
          </>
        }
      >
        <Textarea
          aria-label={t("instructions")}
          placeholder={t("instructionsPlaceholder")}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          autosize={{ minRows: 3, maxRows: 10 }}
        />
      </Dialog>
    </Section>
  )
}

const Feedback = ({ t }: { readonly t: T }) => (
  <Section title={t("feedback")}>
    <Demo>
      <Button
        onClick={() =>
          toast({
            title: t("toastNeutral"),
            action: { label: t("undo"), onClick: () => {} },
            durationMs: 6000,
          })
        }
      >
        {t("showToast")}
      </Button>
      <Button onClick={() => toast({ tone: "danger", title: t("toastDanger"), href: "#/" })}>
        danger
      </Button>
      <Button onClick={() => toast({ tone: "success", title: t("toastSuccess") })}>success</Button>
      <Spinner label={t("loading")} />
    </Demo>
    <div className="flex flex-col gap-2">
      <Banner tone="info">{t("bannerInfo")}</Banner>
      <Banner tone="working">{t("bannerWorking")}</Banner>
      <Banner tone="waiting" onDismiss={() => {}}>
        {t("bannerWaiting")}
      </Banner>
      <Banner tone="success">{t("bannerSuccess")}</Banner>
      <Banner
        tone="danger"
        actions={
          <Button size="sm" onClick={() => {}}>
            {t("retry")}
          </Button>
        }
      >
        {t("bannerDanger")}
      </Banner>
    </div>
  </Section>
)

type Shown = "loading" | "ready" | "empty" | "failed" | "stale"

const States = ({ t }: { readonly t: T }) => {
  const [shown, setShown] = useState<Shown>("ready")
  const rows = shown === "empty" ? [] : ["fix-login-redirect", "docs-api", "review-web-7"]
  const state: Loadable<ReadonlyArray<string>> =
    shown === "loading"
      ? Loadable.loading
      : shown === "failed"
        ? Loadable.failed(t("errorBody"))
        : shown === "stale"
          ? Loadable.failed(t("errorBody"), { value: rows, at: NOW - 12 * MINUTE })
          : Loadable.ready(rows)
  return (
    <Section title={t("states")}>
      <Card padding="none">
        <EmptyState
          size="hero"
          icon={MessagesSquare}
          title={t("emptyTitle")}
          description={t("emptyBody")}
          primary={
            <Button variant="primary" size="lg" icon={Plus}>
              {t("newSession")}
            </Button>
          }
          secondary={
            <Button variant="ghost" size="lg" icon={BookOpen}>
              {t("readDocs")}
            </Button>
          }
        />
      </Card>
      <Card padding="none">
        <PageNotFound
          title={t("notFoundTitle")}
          description={t("notFoundBody")}
          breadcrumb={[{ label: t("runs"), href: "#/runs" }]}
          back={{ label: t("notFoundBack"), href: "#/runs" }}
        />
      </Card>
      <div className="grid gap-3 md:grid-cols-2">
        <Card padding="none">
          <ErrorState
            title={t("errorTitle")}
            message={t("errorBody")}
            detail={SAMPLE_ERROR}
            onRetry={() => {}}
          />
        </Card>
        <Card>
          <div className="flex flex-col gap-4">
            <EmptyState size="inline" icon={CircleCheck} title={t("emptyInline")} />
            <SkeletonHeader />
            <SkeletonText lines={3} />
            <div className="flex gap-2">
              <Skeleton className="size-8 rounded-full" />
              <Skeleton className="h-8 flex-1" />
            </div>
          </div>
        </Card>
      </div>
      <SegmentedControl
        aria-label="AsyncContent"
        size="sm"
        value={shown}
        onChange={setShown}
        options={[
          { value: "loading", label: t("loading") },
          { value: "ready", label: t("ready") },
          { value: "empty", label: t("empty") },
          { value: "failed", label: t("failed") },
          { value: "stale", label: t("stale") },
        ]}
      />
      <AsyncContent
        state={state}
        errorTitle={t("errorTitle")}
        onRetry={() => setShown("ready")}
        skeleton={
          <Card padding="none">
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </Card>
        }
        isEmpty={(value) => value.length === 0}
        empty={
          <Card padding="none">
            <EmptyState
              icon={MessagesSquare}
              title={t("emptyTitle")}
              description={t("emptyBody")}
              primary={
                <Button variant="primary" icon={Plus}>
                  {t("newSession")}
                </Button>
              }
            />
          </Card>
        }
      >
        {(value) => (
          <Card padding="none">
            {value.map((name) => (
              <Row
                key={name}
                title={name}
                meta={["api", <RelativeTime key="at" at={NOW - 4 * MINUTE} />]}
              />
            ))}
          </Card>
        )}
      </AsyncContent>
    </Section>
  )
}

interface SampleRow {
  readonly key: string
  readonly title: string
  readonly status: ReactNode
  readonly at: number
  readonly group: string
  readonly tone?: "waiting"
}

const Lists = ({ t }: { readonly t: T }) => {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set(["docs"]))
  const rows: ReadonlyArray<SampleRow> = [
    {
      key: "fix",
      title: t("rowFix"),
      status: <StatusBadge tone="waiting" icon={Hand} label={t("statusWaiting")} />,
      at: NOW - 2 * MINUTE,
      group: t("today"),
      tone: "waiting",
    },
    {
      key: "docs",
      title: t("rowDocs"),
      status: <StatusBadge tone="working" icon={DaiveLoader} label={t("statusWorking")} spinning />,
      at: NOW - 38 * MINUTE,
      group: t("today"),
    },
    {
      key: "review",
      title: t("rowReview"),
      status: <StatusBadge tone="success" icon={CircleCheck} label={t("statusSucceeded")} />,
      at: NOW - 26 * 60 * MINUTE,
      group: t("earlier"),
    },
  ]
  return (
    <Section title={t("lists")} count={rows.length}>
      <List
        aria-label={t("sessions")}
        items={rows}
        getKey={(row) => row.key}
        selection={{ selected, onChange: setSelected }}
        selectLabel={(row) => t("select", { name: row.title })}
        renderRow={(row) => (
          <Row
            href={`#/sessions/${row.key}`}
            leading={<MessagesSquare aria-hidden className="size-4" />}
            title={row.title}
            meta={["api", <GitBranchMeta key="branch" />, <RelativeTime key="at" at={row.at} />]}
            trailing={row.status}
            tone={row.tone}
            selected={selected.has(row.key)}
            actions={
              <Menu
                trigger={<IconButton icon={Ellipsis} label={t("more")} size="sm" data-actions="" />}
                items={[
                  { key: "archive", label: t("archive"), icon: Archive },
                  { key: "delete", label: t("delete"), icon: Trash2, tone: "danger" },
                ]}
                align="end"
              />
            }
          />
        )}
      />
      <List
        aria-label={t("sessions")}
        variant="plain"
        items={rows}
        getKey={(row) => row.key}
        grouped={(row) => row.group}
        renderRow={(row) => (
          <Row
            title={row.title}
            trailing={<RelativeTime at={row.at} />}
            density="single"
            onClick={() => {}}
          />
        )}
      />
      <div className="grid gap-3 md:grid-cols-3">
        <Card header={<span className="text-title font-medium">{t("cardTitle")}</span>}>
          <p className="text-body text-secondary">{t("cardBody")}</p>
        </Card>
        <Card tone="danger" interactive footer={<Button size="sm">{t("retry")}</Button>}>
          <p className="text-body">{t("cardBody")}</p>
        </Card>
        <Card padding="sm">
          <div className="flex flex-col gap-1 text-small text-secondary">
            <span className="font-medium text-primary">{t("times")}</span>
            <RelativeTime at={NOW - 10_000} />
            <RelativeTime at={NOW - 3 * MINUTE} />
            <RelativeTime at={NOW - 3 * 60 * MINUTE} />
            <RelativeTime at={NOW - 30 * 60 * MINUTE} />
            <RelativeTime at={NOW - 4 * 24 * 60 * MINUTE} />
            <RelativeTime at={NOW - 40 * 24 * 60 * MINUTE} />
          </div>
        </Card>
      </div>
    </Section>
  )
}

const GitBranchMeta = () => (
  <span className="inline-flex items-center gap-1 font-mono text-mono-sm">
    <GitBranch aria-hidden className="size-3" />
    feat/login
  </span>
)

const Content = ({ t }: { readonly t: T }) => (
  <Section title={t("content")}>
    <CodeBlock code={SAMPLE_CODE} language="sh" lineNumbers />
    <CodeBlock code={SAMPLE_CODE} filename="scripts/ready-for-review.sh" maxLines={3} />
    <Card>
      <Markdown
        source={SAMPLE_MARKDOWN}
        references={(text) =>
          [...text.matchAll(/[\w-]+\/[\w-]+!\d+/g)].map((match) => ({
            start: match.index,
            end: match.index + match[0].length,
            chip: (
              <Chip icon={GitMerge} mono href="#/p/mr">
                {match[0]}
              </Chip>
            ),
          }))
        }
        fold={{ maxHeight: 360 }}
        className="[--fold-bg:var(--daive-raised)]"
      />
    </Card>
  </Section>
)
