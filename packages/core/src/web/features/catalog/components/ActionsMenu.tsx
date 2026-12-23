import {
  type ActionMenu,
  bindingFor,
  type CatalogSnapshot,
  isInMenus,
  launchableIn,
  type MenuItem,
  type Subject,
  subjectKey,
  type TargetRef,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { IconButton, Menu, type MenuEntry } from "@daive/sdk/ui"
import {
  hrefOf,
  type SubjectLook,
  type TargetPageGroup,
  useSubjectLook,
  useTargetPages,
} from "@daive/sdk/web"
import { AsyncResult } from "effect/reactivity"
import { Zap } from "lucide-react"
import { useState } from "react"
import { launch } from "../data/launchStore.ts"
import { useMenuContext, useWatchedTargets } from "../data/useCatalog.ts"
import { CatalogWebMessages } from "../messages.ts"
import { needTexts } from "../model/launchModel.ts"
import { filterMenu, menuOf, needsWorkspace, sharedReasons } from "../model/menuModel.ts"

type Show = (text: Text) => string

const itemEntry = (
  item: MenuItem,
  targets: ReadonlyArray<TargetRef>,
  catalog: CatalogSnapshot,
  look: SubjectLook,
  prefix: string,
  show: Show,
  /** Its reason is the menu's note: the item is greyed without repeating it. */
  noted: boolean,
): MenuEntry => {
  const reasons = needTexts(item.reasons, null, catalog)
  const [reason] = reasons
  const said = launchableIn(catalog, item.subject)?.description
  const description = said === undefined || show(said) === "" ? undefined : said
  return {
    key: `${prefix}${subjectKey(item.subject)}`,
    icon: look.icon,
    tint: look.tint,
    label: <TextView text={item.label} />,
    ...(item.enabled
      ? {
          onSelect: () => launch({ targets, subject: item.subject }),
          ...(description === undefined
            ? {}
            : { description: <TextView text={description} />, hint: show(description) }),
        }
      : noted
        ? { disabled: true, hint: reasons.map(show).join(" ") }
        : {
            disabledReason: reason === undefined ? null : <TextView text={reason} />,
            hint: reasons.map(show).join(" "),
          }),
  }
}

/** The entries of the menu: recommended first, then by kind of action. */
const entriesOf = (
  menu: ActionMenu,
  targets: ReadonlyArray<TargetRef>,
  catalog: CatalogSnapshot,
  lookOf: (subject: Subject) => SubjectLook,
  recommended: string,
  show: Show,
  noted: boolean,
): ReadonlyArray<MenuEntry> => [
  ...(menu.recommended.length === 0
    ? []
    : [
        { type: "label" as const, key: "recommended", label: recommended, tone: "accent" as const },
        ...menu.recommended.map((item) =>
          itemEntry(item, targets, catalog, lookOf(item.subject), "r:", show, noted),
        ),
      ]),
  ...menu.groups.flatMap(
    (group, index): ReadonlyArray<MenuEntry> => [
      ...(index === 0 && menu.recommended.length === 0
        ? []
        : [{ type: "separator" as const, key: `s:${group.kind}` }]),
      { type: "label", key: `g:${group.kind}`, label: <TextView text={group.label} /> },
      ...group.items.map((item) =>
        itemEntry(item, targets, catalog, lookOf(item.subject), "", show, noted),
      ),
    ],
  ),
]

/** The links to the pages that open on `target`, by group, those the filter `query` keeps. */
const pageEntries = (
  groups: ReadonlyArray<TargetPageGroup>,
  target: TargetRef,
  query: string,
  show: Show,
): ReadonlyArray<MenuEntry> => {
  const words = query.trim().toLowerCase()
  return groups.flatMap((group): ReadonlyArray<MenuEntry> => {
    const pages = group.pages.filter((page) =>
      [
        show(page.label),
        show(group.label),
        page.description === undefined ? "" : show(page.description),
      ]
        .join(" ")
        .toLowerCase()
        .includes(words),
    )
    if (pages.length === 0) return []
    return [
      { type: "separator", key: `s:pages:${group.id}` },
      { type: "label", key: `g:pages:${group.id}`, label: <TextView text={group.label} /> },
      ...pages.map(
        (page): MenuEntry => ({
          key: `page:${group.id}:${page.key}`,
          label: <TextView text={page.label} />,
          icon: page.icon,
          ...(page.tint === undefined ? {} : { tint: page.tint }),
          href: hrefOf(page.route(target)),
          ...(page.description === undefined
            ? {}
            : {
                description: <TextView text={page.description} />,
                hint: show(page.description),
              }),
        }),
      ),
    ]
  })
}

/**
 * `Host.ActionsMenu`: a quiet icon that lights up on hover, opening a panel that says what it
 * launches on, with a filter on top. Each action is one line with its icon in its color, its kind's
 * unless I picked others (`useSubjectLook`); its description shows on the active one. The
 * recommended ones come first; a disabled action stays, greyed, with its reason; when one reason
 * greys several, it is said once on top with what lifts it ("Add a workspace"). Choosing one opens
 * the launch dialog. After them, for one target, the pages of the plugins that open on it
 * (`targetPages`). No icon at all when neither an action nor a page is for this kind of target.
 */
export const ActionsMenu = ({
  targets,
  align,
  label,
  variant = "quiet",
}: {
  readonly targets: ReadonlyArray<TargetRef>
  readonly align?: "start" | "end"
  /** What the icon button says to a screen reader, when the row names its target otherwise. */
  readonly label?: string
  /** `outline`: bordered, beside bordered buttons (a page's header); `quiet` on a row. */
  readonly variant?: "quiet" | "outline"
}) => {
  const t = useT(CatalogWebMessages)
  const show = useText()
  const lookOf = useSubjectLook()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const catalog = useMenuContext()
  const lookups = useWatchedTargets(targets)
  // The targets by their reference (`team/api!41`, `qa-polish`), never by their id.
  const said = AsyncResult.isSuccess(lookups)
    ? lookups.value.flatMap((one) => (one._tag === "Found" ? [one.snapshot.label] : []))
    : []
  const triggerLabel =
    label ??
    (said.length === targets.length && said.length > 0
      ? t("actionsOf", { target: said.join(", ") })
      : t("actions"))

  const [only] = targets
  const single = targets.length === 1 && only !== undefined ? only : null
  const pages = useTargetPages(single?.kind ?? null)

  // Nothing can ever launch on this kind of target: no icon.
  const kinds = [...new Set(targets.map((target) => target.kind))]
  const anyAction =
    catalog === null ||
    catalog.context.launchables.some(
      (launchable) =>
        isInMenus(launchable) && kinds.every((kind) => bindingFor(launchable, kind) !== undefined),
    )
  const ready =
    open && catalog !== null && AsyncResult.isSuccess(lookups)
      ? menuOf(lookups.value, catalog.context)
      : null
  const title =
    ready?._tag === "Ready" ? t("launchOnTarget", { target: ready.target.label }) : undefined
  // One reason greys several actions (no workspace follows the project): said once, on top.
  const shared = ready?._tag === "Ready" ? sharedReasons(ready.menu) : null
  const note =
    shared === null || catalog === null
      ? undefined
      : {
          text: needTexts(shared, null, catalog.catalog).map(show).join(" "),
          ...(needsWorkspace(shared)
            ? { action: { label: t("addWorkspace"), href: hrefOf("/workspaces?add=1") } }
            : {}),
        }

  const links = open && single !== null ? pageEntries(pages, single, query, show) : []
  const actions = ((): ReadonlyArray<MenuEntry> => {
    if (!open || !anyAction) return []
    if (catalog === null || AsyncResult.isInitial(lookups)) {
      return [{ key: "loading", label: t("loading"), disabledReason: null }]
    }
    if (!AsyncResult.isSuccess(lookups)) {
      return [{ key: "failed", label: t("readFailed"), disabledReason: null }]
    }
    const state = menuOf(lookups.value, catalog.context)
    if (state._tag === "Gone") {
      return [{ key: "gone", label: <TextView text={state.reason} />, disabledReason: null }]
    }
    const kindLabels = new Map(state.menu.groups.map((group) => [group.kind, show(group.label)]))
    const menu = filterMenu(state.menu, query, (item) => {
      const description = launchableIn(catalog.catalog, item.subject)?.description
      return [
        show(item.label),
        kindLabels.get(item.subject.kind) ?? "",
        description === undefined ? "" : show(description),
      ].join(" ")
    })
    const entries = entriesOf(
      menu,
      targets,
      catalog.catalog,
      lookOf,
      t("recommendedHere"),
      show,
      shared !== null,
    )
    if (entries.length > 0 || links.length > 0) return entries
    return [
      {
        key: "none",
        label: query.trim() === "" ? t("noActionApplies") : t("noActionMatches"),
        disabledReason: null,
      },
    ]
  })()

  // The first group of a menu has no rule above it.
  const items = actions.length === 0 ? links.slice(1) : [...actions, ...links]

  if (!anyAction && pages.length === 0) return null

  return (
    <Menu
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setQuery("")
      }}
      align={align ?? "end"}
      aria-label={t("actions")}
      width="actions"
      descriptions="active"
      title={title}
      note={note}
      filter={{ value: query, onChange: setQuery, placeholder: t("filterActions") }}
      items={items}
      trigger={
        // `a` opens it: on a row, its list finds it; on a target page, the shell does.
        <IconButton
          icon={Zap}
          label={triggerLabel}
          shortcut="a"
          data-actions=""
          className={
            variant === "outline"
              ? "border border-default bg-raised text-secondary shadow-xs hover:bg-hover hover:text-accent data-[state=open]:border-accent/40 data-[state=open]:bg-accent-soft data-[state=open]:text-accent"
              : "border border-transparent text-tertiary hover:border-default hover:bg-surface hover:text-accent data-[state=open]:border-accent/40 data-[state=open]:bg-accent-soft data-[state=open]:text-accent"
          }
        />
      }
    />
  )
}
