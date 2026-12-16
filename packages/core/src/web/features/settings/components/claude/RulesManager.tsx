import { useT } from "@daive/sdk/i18n/react"
import {
  Badge,
  Button,
  CountBadge,
  IconButton,
  InlineStatus,
  Input,
  Menu,
  SearchField,
  SegmentedControl,
  Tooltip,
  toast,
} from "@daive/sdk/ui"
import {
  ArrowRight,
  Ban,
  Check,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Ellipsis,
  Hand,
  type LucideIcon,
  Plug,
  Plus,
  Terminal,
  Wrench,
  X,
} from "lucide-react"
import { useId, useRef, useState } from "react"
import {
  alsoIn,
  groupLabel,
  groupsOf,
  isRule,
  movedRule,
  type ParsedRule,
  type RuleGroup,
  type RuleLists,
  withoutRule,
  withRule,
} from "../../model/claudeRules.ts"
import {
  permissionsOf,
  permissionsPatch,
  RULE_LISTS,
  type RuleList,
} from "../../model/claudeSettings.ts"
import { ClaudeWebMessages } from "./messages.ts"
import { type Saved, useImmediatePatch } from "./useClaudeSave.ts"

const LIST_ICONS: Readonly<Record<RuleList, LucideIcon>> = { allow: Check, ask: Hand, deny: Ban }

const LIST_KEYS = {
  allow: { title: "list_allow", help: "list_allowHelp" },
  ask: { title: "list_ask", help: "list_askHelp" },
  deny: { title: "list_deny", help: "list_denyHelp" },
} as const satisfies Readonly<Record<RuleList, { title: string; help: string }>>

/** Above this many rules, the groups start folded: their names and counts say enough. */
const FOLDED_FROM = 24

const groupIcon = (group: RuleGroup): LucideIcon =>
  group.kind === "mcp" ? Plug : group.group === "Bash" ? Terminal : Wrench

/**
 * A rule: what of the tool it names, the other lists that hold it too, its actions. The only rule
 * of its tool (`compact`) stands for the group, on one line with the tool's name.
 */
const RuleRow = ({
  parsed,
  compact,
  list,
  lists,
  onMove,
  onRemove,
}: {
  readonly parsed: ParsedRule
  readonly compact?: RuleGroup | undefined
  readonly list: RuleList
  readonly lists: RuleLists
  readonly onMove: (to: RuleList) => void
  readonly onRemove: () => void
}) => {
  const t = useT(ClaudeWebMessages)
  const others = alsoIn(lists, list, parsed.rule)
  const Icon = compact === undefined ? null : groupIcon(compact)
  return (
    <li
      className={`group flex min-h-9 items-center gap-2 py-1 pr-2 hover:bg-hover ${Icon === null ? "pl-10" : "pl-3"}`}
    >
      {Icon === null || compact === undefined ? null : (
        <>
          <span aria-hidden className="size-3.5 shrink-0" />
          <Icon aria-hidden className="size-4 shrink-0 text-secondary" />
          <span className="shrink-0 font-mono text-mono-sm font-medium text-primary">
            {groupLabel(compact.group)}
          </span>
        </>
      )}
      <span
        className={`min-w-0 flex-1 truncate font-mono text-mono-sm ${Icon === null ? "" : "text-secondary"}`}
        title={parsed.rule}
      >
        {parsed.specifier ?? (
          <span className="font-sans text-small text-tertiary italic">
            {parsed.kind === "mcp" ? t("wholeServer") : t("wholeTool")}
          </span>
        )}
      </span>
      {others.map((other) => (
        <Tooltip key={other} content={t("ruleAlsoInHelp")}>
          <span>
            <Badge tone="warning" variant="soft">
              {t("ruleAlsoIn", { list: t(LIST_KEYS[other].title) })}
            </Badge>
          </span>
        </Tooltip>
      ))}
      <Menu
        align="end"
        aria-label={t("ruleActions", { rule: parsed.rule })}
        trigger={
          <IconButton
            icon={Ellipsis}
            size="sm"
            label={t("ruleActions", { rule: parsed.rule })}
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
          />
        }
        items={[
          ...RULE_LISTS.filter((other) => other !== list).map((other) => ({
            key: other,
            icon: ArrowRight,
            label: t("ruleMoveTo", { list: t(LIST_KEYS[other].title) }),
            onSelect: () => onMove(other),
          })),
          { type: "separator" as const, key: "sep" },
          {
            key: "remove",
            icon: X,
            tone: "danger" as const,
            label: t("ruleRemove", { rule: parsed.rule }),
            onSelect: onRemove,
          },
        ]}
      />
    </li>
  )
}

/** A tool and its rules, folded to its name and count. */
const GroupRows = ({
  group,
  open,
  onToggle,
  children,
}: {
  readonly group: RuleGroup
  readonly open: boolean
  readonly onToggle: () => void
  readonly children: React.ReactNode
}) => {
  const t = useT(ClaudeWebMessages)
  const Icon = groupIcon(group)
  const id = useId()
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
        className="flex h-9 w-full items-center gap-2 px-3 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2"
      >
        <ChevronRight
          aria-hidden
          className={`size-3.5 shrink-0 text-tertiary transition-transform ${open ? "rotate-90" : ""}`}
        />
        <Icon aria-hidden className="size-4 shrink-0 text-secondary" />
        <span className="truncate font-mono text-mono-sm font-medium text-primary">
          {groupLabel(group.group)}
        </span>
        {group.kind === "mcp" ? (
          <span className="text-caption text-tertiary">{t("mcpServer")}</span>
        ) : null}
        <span className="flex-1" />
        <CountBadge count={group.rules.length} label={t("rulesCount", { n: group.rules.length })} />
      </button>
      {open ? (
        <ul id={id} className="pb-1">
          {children}
        </ul>
      ) : null}
    </li>
  )
}

/**
 * The rules of `permissions`, one list at a time (allowed, to confirm, denied), grouped by tool;
 * each change is saved at once, a removal can be undone from its toast.
 */
export const RulesManager = ({ saved }: { readonly saved: Saved }) => {
  const t = useT(ClaudeWebMessages)
  const { state, send } = useImmediatePatch(saved)
  const permissions = permissionsOf(saved.document)
  const lists: RuleLists = {
    allow: permissions.allow,
    ask: permissions.ask,
    deny: permissions.deny,
  }
  const [list, setList] = useState<RuleList>("allow")
  const [query, setQuery] = useState("")
  const [adding, setAdding] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  // Folded or not, per group; a group not named follows the list's size.
  const [toggled, setToggled] = useState<Readonly<Record<string, boolean>>>({})
  const apply = (next: RuleLists) => send(permissionsPatch(saved.document, next))
  // A toast's undo comes after other saves: it acts on the file as it is then.
  const latest = useRef({ lists, apply })
  latest.current = { lists, apply }

  const rules = lists[list]
  const groups = groupsOf(rules, query)
  const foldedByDefault = rules.length >= FOLDED_FROM && query === ""
  // A small group stays open: folding it would hide as much as it shows.
  const isOpen = (group: RuleGroup) =>
    toggled[group.group] ?? (group.rules.length <= 3 || !foldedByDefault)
  const foldable = groups.filter((group) => group.rules.length > 1)
  const allOpen = foldable.every(isOpen)

  const add = async () => {
    const text = adding.trim()
    if (text === "") return
    if (!isRule(text)) return setProblem(t("ruleInvalid"))
    const next = withRule(lists, list, text)
    if (next === null) return setProblem(t("ruleTwice"))
    setProblem(null)
    if (await apply(next)) {
      setAdding("")
      setToggled({ ...toggled, [groupsOf([text])[0]?.group ?? text]: true })
    }
  }
  const remove = async (rule: string) => {
    if (!(await apply(withoutRule(lists, list, rule)))) return
    const from = list
    toast({
      title: t("ruleRemoved", { rule }),
      action: {
        label: t("undo"),
        onClick: () => {
          const next = withRule(latest.current.lists, from, rule)
          if (next !== null) void latest.current.apply(next)
        },
      },
    })
  }
  const move = async (rule: string, to: RuleList) => {
    if (await apply(movedRule(lists, rule, list, to)))
      toast({ title: t("ruleMoved", { rule, list: t(LIST_KEYS[to].title) }) })
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl<RuleList>
          aria-label={t("rules")}
          value={list}
          onChange={(next) => {
            setList(next)
            setProblem(null)
          }}
          options={RULE_LISTS.map((one) => ({
            value: one,
            label: t(LIST_KEYS[one].title),
            icon: LIST_ICONS[one],
            count: lists[one].length,
          }))}
        />
        <p className="min-w-0 flex-1 text-small text-secondary">{t(LIST_KEYS[list].help)}</p>
        <InlineStatus state={state} />
      </div>
      <div className="overflow-hidden rounded-xl border border-default bg-raised shadow-xs">
        <form
          className="flex flex-wrap items-center gap-2 border-b border-subtle p-3"
          onSubmit={(event) => {
            event.preventDefault()
            void add()
          }}
        >
          <div className="min-w-48 flex-1">
            <Input
              aria-label={t("ruleAddLabel", { list: t(LIST_KEYS[list].title) })}
              className="font-mono"
              placeholder={t("rulePlaceholder")}
              value={adding}
              invalid={problem !== null}
              onChange={(event) => {
                setAdding(event.target.value)
                setProblem(null)
              }}
            />
          </div>
          <Button type="submit" variant="secondary" icon={Plus} disabled={adding.trim() === ""}>
            {t("ruleAdd")}
          </Button>
          {rules.length > 0 ? (
            <>
              <span aria-hidden className="mx-1 h-5 w-px bg-strong" />
              <div className="w-52">
                <SearchField placeholder={t("rulesFilter")} value={query} onChange={setQuery} />
              </div>
              <IconButton
                icon={allOpen ? ChevronsDownUp : ChevronsUpDown}
                label={allOpen ? t("collapseAll") : t("expandAll")}
                onClick={() =>
                  setToggled(Object.fromEntries(foldable.map((group) => [group.group, !allOpen])))
                }
              />
            </>
          ) : null}
          {problem === null ? null : (
            <p role="alert" className="basis-full text-small text-danger">
              {problem}
            </p>
          )}
        </form>
        {groups.length === 0 ? (
          <p className="px-4 py-6 text-center text-small text-tertiary">
            {rules.length === 0 ? t("rulesEmpty") : t("rulesNoMatch")}
          </p>
        ) : (
          <ul aria-label={t(LIST_KEYS[list].title)} className="divide-y divide-subtle">
            {groups.map((group) =>
              group.rules.length === 1 && group.rules[0] !== undefined ? (
                <RuleRow
                  key={group.group}
                  parsed={group.rules[0]}
                  compact={group}
                  list={list}
                  lists={lists}
                  onMove={(to) => void move(group.rules[0]?.rule ?? "", to)}
                  onRemove={() => void remove(group.rules[0]?.rule ?? "")}
                />
              ) : (
                <GroupRows
                  key={group.group}
                  group={group}
                  open={isOpen(group)}
                  onToggle={() => setToggled({ ...toggled, [group.group]: !isOpen(group) })}
                >
                  {group.rules.map((parsed) => (
                    <RuleRow
                      key={parsed.rule}
                      parsed={parsed}
                      list={list}
                      lists={lists}
                      onMove={(to) => void move(parsed.rule, to)}
                      onRemove={() => void remove(parsed.rule)}
                    />
                  ))}
                </GroupRows>
              ),
            )}
          </ul>
        )}
      </div>
    </div>
  )
}
