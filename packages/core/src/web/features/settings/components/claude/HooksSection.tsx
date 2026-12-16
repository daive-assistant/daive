import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Badge,
  Banner,
  Button,
  Chip,
  ConfirmDialog,
  CountBadge,
  EmptyState,
  IconButton,
  InlineStatus,
} from "@daive/sdk/ui"
import { Pencil, Plus, Trash, Webhook } from "lucide-react"
import { useMemo, useState } from "react"
import { SETTINGS } from "../../model/claudeCatalog.ts"
import {
  draftOf,
  emptyDraft,
  type HookAt,
  type HookChange,
  type HookEntry,
  hookSummary,
  hooksOf,
  hooksPatch,
  isHookType,
} from "../../model/claudeHooks.ts"
import { HOOK_TYPE_ICONS, HookDialog } from "./HookDialog.tsx"
import { useClaudeLabels } from "./labels.ts"
import { ClaudeWebMessages } from "./messages.ts"
import { SettingGroups } from "./SettingGroups.tsx"
import { type Saved, useClaudeSave } from "./useClaudeSave.ts"

/** A hook: what it runs, for which tools, with its options as badges. */
const HookRow = ({
  entry,
  onEdit,
  onRemove,
}: {
  readonly entry: HookEntry
  readonly onEdit: () => void
  readonly onRemove: () => void
}) => {
  const t = useT(ClaudeWebMessages)
  const type = isHookType(entry.type) ? entry.type : "command"
  const Icon = HOOK_TYPE_ICONS[type]
  const hook = entry.hook
  return (
    <li className="group flex items-start gap-3 px-4 py-3">
      <span
        className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-sunken text-secondary"
        title={t(`type_${type}`)}
      >
        <Icon aria-hidden className="size-4" />
        <span className="sr-only">{t(`type_${type}`)}</span>
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip mono title={t("hookMatcher")}>
            {entry.matcher ?? t("matcherAny")}
          </Chip>
          {typeof hook.if === "string" ? <Chip mono>{t("hookIf", { rule: hook.if })}</Chip> : null}
          {typeof hook.timeout === "number" ? (
            <Badge tone="neutral" variant="outline">
              {t("hookSeconds", { n: hook.timeout })}
            </Badge>
          ) : null}
          {hook.async === true || hook.asyncRewake === true ? (
            <Badge tone="info" variant="soft">
              {t("hookAsyncBadge")}
            </Badge>
          ) : null}
          {hook.once === true ? (
            <Badge tone="neutral" variant="soft">
              {t("hookOnceBadge")}
            </Badge>
          ) : null}
        </div>
        <code
          className="line-clamp-3 font-mono text-mono-sm break-all whitespace-pre-wrap text-primary"
          title={hookSummary(hook)}
        >
          {hookSummary(hook)}
        </code>
        {typeof hook.statusMessage === "string" ? (
          <p className="text-small text-tertiary">{hook.statusMessage}</p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1 opacity-60 group-hover:opacity-100 focus-within:opacity-100">
        <IconButton
          icon={Pencil}
          size="sm"
          label={t("hookEdit", { event: entry.at.event })}
          onClick={onEdit}
        />
        <IconButton
          icon={Trash}
          size="sm"
          label={t("hookRemove", { event: entry.at.event })}
          onClick={onRemove}
        />
      </div>
    </li>
  )
}

type Editing = { readonly at: HookAt | null; readonly entry: HookEntry | null }

/**
 * Hooks: the switch that turns them all off, then each event that has some, its hooks under it;
 * a hook is added or changed in a dialog, removed after a confirmation.
 */
export const HooksSection = ({ saved }: { readonly saved: Saved }) => {
  const t = useT(ClaudeWebMessages)
  const labels = useClaudeLabels()
  const save = useClaudeSave(saved)
  const events = hooksOf(saved.document)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [removing, setRemoving] = useState<HookEntry | null>(null)
  const [state, setState] = useState<"idle" | "saved">("idle")
  const initial = useMemo(() => (editing?.entry ? draftOf(editing.entry) : emptyDraft()), [editing])
  const change = async (hookChange: HookChange) => {
    const failure = await save({ _tag: "Patch", patch: hooksPatch(saved.document, hookChange) })
    if (failure === null) setState("saved")
    return failure
  }
  const disabled = saved.document.disableAllHooks === true
  return (
    <div className="flex flex-col gap-6">
      <SettingGroups saved={saved} settings={SETTINGS.filter((one) => one.section === "hooks")} />
      {disabled && events.length > 0 ? <Banner tone="warning">{t("hooksDisabled")}</Banner> : null}
      {events.length === 0 ? (
        <EmptyState
          framed
          size="section"
          icon={Webhook}
          title={t("hooksEmptyTitle")}
          description={t("hooksEmptyBody")}
          primary={
            <Button icon={Plus} onClick={() => setEditing({ at: null, entry: null })}>
              {t("hookAdd")}
            </Button>
          }
        />
      ) : (
        <>
          <div className="flex items-center gap-3">
            <Button
              icon={Plus}
              variant="secondary"
              onClick={() => setEditing({ at: null, entry: null })}
            >
              {t("hookAdd")}
            </Button>
            <InlineStatus state={state} />
          </div>
          {events.map(({ event, hooks }) => (
            <section
              key={event}
              aria-label={event}
              className={`overflow-hidden rounded-xl border border-default bg-raised shadow-xs ${disabled ? "opacity-60" : ""}`}
            >
              <header className="flex items-center gap-3 border-b border-subtle bg-sunken/40 px-4 py-2.5">
                <h3 className="font-mono text-mono-sm font-semibold text-primary">{event}</h3>
                <p className="min-w-0 flex-1 truncate text-small text-secondary">
                  {labels.event(event)}
                </p>
                <CountBadge count={hooks.length} label={t("hooksCount", { n: hooks.length })} />
              </header>
              <ul className="divide-y divide-subtle">
                {hooks.map((entry) => (
                  <HookRow
                    key={`${entry.at.group}.${entry.at.index}`}
                    entry={entry}
                    onEdit={() => setEditing({ at: entry.at, entry })}
                    onRemove={() => setRemoving(entry)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
      <HookDialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null)
        }}
        editing={editing?.at != null}
        initial={initial}
        onSave={async (draft) => {
          const at = editing?.at ?? null
          const failure = await change(
            at === null ? { _tag: "add", draft } : { _tag: "update", at, draft },
          )
          return failure === null ? null : labels.text(failure)
        }}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null)
        }}
        tone="danger"
        title={t("hookRemoveTitle")}
        body={
          removing === null ? undefined : (
            <code className="font-mono text-mono-sm">{hookSummary(removing.hook)}</code>
          )
        }
        confirmLabel={t("hookRemoveConfirm")}
        onConfirm={async () => {
          if (removing === null) return
          const failure = await change({ _tag: "remove", at: removing.at })
          if (failure !== null) throw failure
        }}
        describeError={(cause) =>
          typeof cause === "object" && cause !== null && ("key" in cause || "literal" in cause) ? (
            <TextView text={cause as never} />
          ) : (
            t("saveFailed")
          )
        }
      />
    </div>
  )
}
