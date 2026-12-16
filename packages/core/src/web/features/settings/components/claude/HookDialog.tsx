import { useT } from "@daive/sdk/i18n/react"
import {
  Button,
  Dialog,
  Disclosure,
  Field,
  Input,
  SegmentedControl,
  Select,
  Switch,
  Textarea,
} from "@daive/sdk/ui"
import { Bot, Globe, type LucideIcon, MessageSquare, Plug, Terminal } from "lucide-react"
import { useEffect, useState } from "react"
import {
  draftProblemOf,
  HOOK_EVENTS,
  HOOK_TYPES,
  type HookDraft,
  type HookType,
  TOOL_EVENTS,
} from "../../model/claudeHooks.ts"
import { useClaudeLabels } from "./labels.ts"
import { ClaudeWebMessages } from "./messages.ts"

export const HOOK_TYPE_ICONS: Readonly<Record<HookType, LucideIcon>> = {
  command: Terminal,
  prompt: MessageSquare,
  agent: Bot,
  http: Globe,
  mcp_tool: Plug,
}

const BODY_KEYS = {
  command: ["body_command", "body_commandHelp"],
  prompt: ["body_prompt", "body_promptHelp"],
  agent: ["body_agent", "body_agentHelp"],
  http: ["body_http", "body_httpHelp"],
} as const

/**
 * A hook to add or change: its event and filter, what it runs, and its options folded away. The
 * draft is saved by `onSave`, which says whether it was.
 */
export const HookDialog = ({
  open,
  onOpenChange,
  initial,
  editing,
  onSave,
}: {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly initial: HookDraft
  readonly editing: boolean
  readonly onSave: (draft: HookDraft) => Promise<string | null>
}) => {
  const t = useT(ClaudeWebMessages)
  const labels = useClaudeLabels()
  const [draft, setDraft] = useState(initial)
  const [failure, setFailure] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  useEffect(() => {
    if (open) {
      setDraft(initial)
      setFailure(null)
    }
  }, [open, initial])
  const set = (change: Partial<HookDraft>) => setDraft({ ...draft, ...change })
  const problem = draftProblemOf(draft)
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial)
  const submit = async () => {
    if (problem !== null) return
    setPending(true)
    const failed = await onSave(draft)
    setPending(false)
    if (failed === null) onOpenChange(false)
    else setFailure(failed)
  }
  const events: ReadonlyArray<string> = (HOOK_EVENTS as ReadonlyArray<string>).includes(draft.event)
    ? HOOK_EVENTS
    : [draft.event, ...HOOK_EVENTS]
  const toolEvent = TOOL_EVENTS.includes(draft.event)
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="wide"
      dirty={dirty}
      title={editing ? t("hookEditTitle") : t("hookAddTitle")}
      footerStatus={
        failure ??
        (problem === null || !dirty ? undefined : (
          <span className="text-danger">{t(`hookProblem_${problem}`)}</span>
        ))
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("hookCancel")}
          </Button>
          <Button
            variant="primary"
            pending={pending}
            disabled={problem !== null || !dirty}
            onClick={() => void submit()}
          >
            {t("hookSave")}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("hookEvent")} help={labels.event(draft.event)}>
            {(ids) => (
              <Select<string>
                id={ids.id}
                aria-describedby={ids.describedBy}
                value={draft.event}
                onChange={(event) => set({ event })}
                options={events.map((event) => ({
                  value: event,
                  label: <span className="font-mono">{event}</span>,
                }))}
              />
            )}
          </Field>
          <Field
            label={t("hookMatcher")}
            help={toolEvent ? t("hookMatcherToolHelp") : t("hookMatcherHelp")}
          >
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                className="font-mono"
                placeholder={toolEvent ? "Edit|Write" : ""}
                value={draft.matcher}
                invalid={problem === "matcher"}
                onChange={(event) => set({ matcher: event.target.value })}
              />
            )}
          </Field>
        </div>
        <SegmentedControl<HookType>
          aria-label={t("hookType")}
          fill
          value={draft.type}
          onChange={(type) => set({ type })}
          options={HOOK_TYPES.map((type) => ({
            value: type,
            label: t(`type_${type}`),
            icon: HOOK_TYPE_ICONS[type],
          }))}
        />
        {draft.type === "mcp_tool" ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("hookServer")}>
              {(ids) => (
                <Input
                  id={ids.id}
                  className="font-mono"
                  value={draft.server}
                  onChange={(event) => set({ server: event.target.value })}
                />
              )}
            </Field>
            <Field label={t("hookTool")}>
              {(ids) => (
                <Input
                  id={ids.id}
                  className="font-mono"
                  value={draft.tool}
                  onChange={(event) => set({ tool: event.target.value })}
                />
              )}
            </Field>
          </div>
        ) : (
          <Field label={t(BODY_KEYS[draft.type][0])} help={t(BODY_KEYS[draft.type][1])}>
            {(ids) =>
              draft.type === "http" ? (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  className="font-mono"
                  placeholder="http://localhost:8080/hook"
                  value={draft.body}
                  onChange={(event) => set({ body: event.target.value })}
                />
              ) : (
                <Textarea
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  mono={draft.type === "command"}
                  autosize={{ minRows: 3, maxRows: 12 }}
                  placeholder={
                    draft.type === "command" ? 'npx prettier --write "$CLAUDE_FILE_PATHS"' : ""
                  }
                  value={draft.body}
                  onChange={(event) => set({ body: event.target.value })}
                />
              )
            }
          </Field>
        )}
        {draft.type === "prompt" || draft.type === "agent" ? (
          <Field label={t("hookModel")} help={t("hookModelHelp")}>
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                className="font-mono"
                placeholder="claude-haiku-5-5"
                value={draft.model}
                onChange={(event) => set({ model: event.target.value })}
              />
            )}
          </Field>
        ) : null}
        <Disclosure title={t("hookMore")} persistKey="settings.claude.hookOptions">
          <div className="flex flex-col gap-4 pt-2">
            <div className="grid grid-cols-[10rem_1fr] gap-3">
              <Field label={t("hookTimeout")} help={t("hookTimeoutHelp")}>
                {(ids) => (
                  <Input
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    inputMode="numeric"
                    value={draft.timeout}
                    invalid={problem === "timeout"}
                    onChange={(event) => set({ timeout: event.target.value })}
                  />
                )}
              </Field>
              <Field label={t("hookStatus")} help={t("hookStatusHelp")}>
                {(ids) => (
                  <Input
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    value={draft.statusMessage}
                    onChange={(event) => set({ statusMessage: event.target.value })}
                  />
                )}
              </Field>
            </div>
            <Field label={t("hookCondition")} help={t("hookConditionHelp")}>
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  className="font-mono"
                  placeholder="Bash(git *)"
                  value={draft.condition}
                  onChange={(event) => set({ condition: event.target.value })}
                />
              )}
            </Field>
            {draft.type === "command" ? (
              <Switch
                label={t("hookAsync")}
                description={t("hookAsyncHelp")}
                checked={draft.async}
                onChange={(async) => set({ async })}
              />
            ) : null}
            <Switch
              label={t("hookOnce")}
              description={t("hookOnceHelp")}
              checked={draft.once}
              onChange={(once) => set({ once })}
            />
          </div>
        </Disclosure>
      </form>
    </Dialog>
  )
}
