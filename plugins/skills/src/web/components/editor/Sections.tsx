import { type Issue, issueText } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  CodeEditor,
  Combobox,
  EditorBar,
  Field,
  IconButton,
  Input,
  ListField,
  Menu,
  SegmentedControl,
  Select,
  Switch,
  Textarea,
} from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import { Eye, Pencil, Plus, TextCursorInput, X } from "lucide-react"
import { type ReactNode, useRef, useState } from "react"
import { SkillsMessages } from "../../../messages.ts"
import {
  COMPATIBILITY_MAX,
  DESCRIPTION_MAX,
  invocationFields,
  invocationOf,
  isBlocking,
  LISTING_MAX,
} from "../../../shared/rules.ts"
import type { Invocation, SkillFields, UnknownField } from "../../../shared/skill.ts"
import {
  bodyLines,
  type EditorState,
  insertAt,
  insertions,
  listingLength,
  withName,
} from "../../model/editor.ts"
import { INVOCATION_ICONS } from "../badges.tsx"

export interface SectionProps {
  readonly state: EditorState
  readonly set: (next: EditorState) => void
  /** The problems of the form, by field. */
  readonly issues: ReadonlyMap<string, ReadonlyArray<Issue>>
}

/** The field `field` of the form, changed. */
const withField = <K extends keyof SkillFields>(
  state: EditorState,
  field: K,
  value: SkillFields[K],
): EditorState => ({ ...state, fields: { ...state.fields, [field]: value } })

/** An anchor the "N problems" button scrolls to. */
const Anchor = ({ field, children }: { readonly field: string; readonly children: ReactNode }) => (
  <div data-field={field} className="scroll-mt-6">
    {children}
  </div>
)

const lineOf = (issues: ReadonlyArray<Issue> | undefined) =>
  issues === undefined || issues.length === 0
    ? undefined
    : issues.map((issue, index) => (
        <span key={`${issue.code}-${index}`} className="block">
          <TextView text={issueText(issue)} />
        </span>
      ))

/** Blocking problems as the field's error, the others as its warning. */
const issueProps = (issues: ReadonlyArray<Issue> | undefined) => ({
  error: lineOf(issues?.filter(isBlocking)),
  warning: lineOf(issues?.filter((one) => !isBlocking(one))),
})

const Counter = ({ count, max }: { readonly count: number; readonly max: number }) => (
  <span className={`font-mono text-[11px] ${count > max ? "text-danger" : "text-tertiary"}`}>
    {count} / {max}
  </span>
)

// ── Identity ─────────────────────────────────────────────────────────────────────────────────

export const IdentitySection = ({ state, set, issues }: SectionProps) => {
  const t = useT(SkillsMessages)
  const { fields } = state
  const listing = listingLength(fields)
  return (
    <div className="flex flex-col gap-5">
      <Anchor field="name">
        <Field
          label={t("field.name")}
          help={state.previous === null ? t("field.nameNewHelp") : t("field.nameHelp")}
          {...issueProps(issues.get("name"))}
        >
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              className="font-mono"
              value={fields.name ?? ""}
              placeholder="review-pr"
              autoFocus={state.previous === null}
              onChange={(event) => set(withName(state, event.target.value))}
            />
          )}
        </Field>
      </Anchor>
      <Anchor field="description">
        <Field
          label={t("field.description")}
          help={t("field.descriptionHelp")}
          labelAside={<Counter count={(fields.description ?? "").length} max={DESCRIPTION_MAX} />}
          {...issueProps(issues.get("description"))}
        >
          {(ids) => (
            <Textarea
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              autosize={{ minRows: 2, maxRows: 8 }}
              value={fields.description ?? ""}
              placeholder={t("field.descriptionPlaceholder")}
              onChange={(event) => set(withField(state, "description", event.target.value))}
            />
          )}
        </Field>
      </Anchor>
      <Anchor field="whenToUse">
        <Field
          label={t("field.whenToUse")}
          help={t("field.whenToUseHelp")}
          labelAside={<Counter count={listing} max={LISTING_MAX} />}
          {...issueProps(issues.get("whenToUse"))}
        >
          {(ids) => (
            <Textarea
              id={ids.id}
              aria-describedby={ids.describedBy}
              autosize={{ minRows: 2, maxRows: 8 }}
              value={fields.whenToUse ?? ""}
              onChange={(event) => set(withField(state, "whenToUse", event.target.value))}
            />
          )}
        </Field>
      </Anchor>
    </div>
  )
}

// ── Invocation ───────────────────────────────────────────────────────────────────────────────

const STATES: ReadonlyArray<Invocation> = ["auto", "manual", "claudeOnly", "inactive"]

export const InvocationSection = ({ state, set, issues }: SectionProps) => {
  const t = useT(SkillsMessages)
  const { fields } = state
  const invocation = invocationOf(fields)
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        {/* Beside the dock on a narrow window, the four choices scroll in their own line. */}
        <div className="max-w-full overflow-x-auto pb-1">
          <SegmentedControl
            aria-label={t("field.invocation")}
            value={invocation}
            onChange={(next) => set({ ...state, fields: { ...fields, ...invocationFields(next) } })}
            options={STATES.map((one) => ({
              value: one,
              label: t(`invocation.${one}.label`),
              icon: INVOCATION_ICONS[one],
            }))}
          />
        </div>
        <p className="text-small text-secondary">{t(`invocation.${invocation}.effect`)}</p>
      </div>
      <Anchor field="argumentHint">
        <Field label={t("field.argumentHint")} help={t("field.argumentHintHelp")}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              className="font-mono"
              value={fields.argumentHint ?? ""}
              placeholder="[issue-number]"
              onChange={(event) => set(withField(state, "argumentHint", event.target.value))}
            />
          )}
        </Field>
      </Anchor>
      <Anchor field="arguments">
        <Field
          label={t("field.arguments")}
          help={t("field.argumentsHelp")}
          {...issueProps(issues.get("arguments"))}
        >
          {(ids) => (
            <ListField
              id={ids.id}
              aria-describedby={ids.describedBy}
              mono
              value={fields.arguments ?? []}
              placeholder="pr"
              validate={(item) => (/^[A-Za-z_]\w*$/.test(item) ? null : t("field.argumentInvalid"))}
              onChange={(next) => set(withField(state, "arguments", next))}
            />
          )}
        </Field>
      </Anchor>
    </div>
  )
}

// ── Instructions ─────────────────────────────────────────────────────────────────────────────

export const InstructionsSection = ({ state, set, issues }: SectionProps) => {
  const t = useT(SkillsMessages)
  const [previewing, setPreviewing] = useState(false)
  const editor = useRef<HTMLTextAreaElement | null>(null)
  const declared = state.fields.arguments ?? []
  const lines = bodyLines(state.body)
  const insert = (text: string) => {
    const area = editor.current
    const start = area?.selectionStart ?? state.body.length
    const end = area?.selectionEnd ?? state.body.length
    const next = insertAt(state.body, start, end, text)
    set({ ...state, body: next.text })
    requestAnimationFrame(() => {
      area?.focus()
      area?.setSelectionRange(next.cursor, next.cursor)
    })
  }
  return (
    <Anchor field="body">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Menu
            aria-label={t("field.insert")}
            trigger={
              <Button variant="secondary" size="sm" icon={TextCursorInput} disabled={previewing}>
                {t("field.insert")}
              </Button>
            }
            items={insertions(declared).map((text) => ({
              key: text,
              label: <span className="font-mono text-[12px]">{text.replace("\n", " ")}</span>,
              onSelect: () => insert(text),
            }))}
          />
          <Button
            variant="ghost"
            size="sm"
            icon={previewing ? Pencil : Eye}
            aria-pressed={previewing}
            onClick={() => setPreviewing(!previewing)}
          >
            {previewing ? t("field.edit") : t("field.preview")}
          </Button>
          <span
            className={`ml-auto text-[11px] ${lines.tooLong ? "text-warning" : "text-tertiary"}`}
          >
            {t("field.bodyLines", { count: lines.count })}
          </span>
        </div>
        {previewing ? (
          <div className="rounded-xl border border-subtle bg-raised px-4 py-3">
            <Markdown source={state.body} variant="docs" />
          </div>
        ) : (
          <CodeEditor
            aria-label={t("field.body")}
            value={state.body}
            onChange={(body) => set({ ...state, body })}
            placeholders={declared}
            placeholderSyntax="dollar"
            textareaRef={editor}
            minLines={12}
            header={<EditorBar file="SKILL.md" hint={t("field.bodyHint")} />}
          />
        )}
        {lineOf(issues.get("body")) === undefined ? null : (
          <div className="text-small text-warning">{lineOf(issues.get("body"))}</div>
        )}
      </div>
    </Anchor>
  )
}

// ── Execution ────────────────────────────────────────────────────────────────────────────────

const MODELS = ["inherit", "opus", "sonnet", "haiku"]
const EFFORTS = ["low", "medium", "high", "xhigh", "max"]
const AGENTS = ["general-purpose", "Explore", "Plan"]
/** The value of a select that leaves the field out of the file. */
const ABSENT = "-"

export const ExecutionSection = ({ state, set, issues }: SectionProps) => {
  const t = useT(SkillsMessages)
  const { fields } = state
  const forked = fields.context === "fork"
  return (
    <div className="flex flex-col gap-5">
      <Anchor field="model">
        <Field
          label={t("field.model")}
          help={forked ? t("field.modelForkHelp") : t("field.modelHelp")}
        >
          {(ids) => (
            <Combobox
              id={ids.id}
              aria-describedby={ids.describedBy}
              mono
              value={fields.model}
              placeholder={t("field.modelSession")}
              options={MODELS.map((value) => ({ value, label: value }))}
              creatable={(query) => (query.trim() === "" ? null : query.trim())}
              labelOf={(value) => value}
              onChange={(value) => set(withField(state, "model", value))}
            />
          )}
        </Field>
      </Anchor>
      <Anchor field="effort">
        <Field
          label={t("field.effort")}
          help={forked ? t("field.effortForkHelp") : t("field.effortHelp")}
        >
          {(ids) => (
            <Select
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={fields.effort ?? ABSENT}
              options={[
                { value: ABSENT, label: t("field.effortSession") },
                ...EFFORTS.map((value) => ({ value, label: value })),
              ]}
              onChange={(value) => set(withField(state, "effort", value === ABSENT ? null : value))}
            />
          )}
        </Field>
      </Anchor>
      <Anchor field="context">
        <Switch
          checked={forked}
          label={t("details.fork")}
          description={t("field.contextHelp")}
          onChange={(on) => set(withField(state, "context", on ? "fork" : null))}
        />
      </Anchor>
      {forked || fields.agent !== null || fields.background !== null ? (
        <div className="flex flex-col gap-5 border-l-2 border-subtle pl-4">
          <Anchor field="agent">
            <Field
              label={t("field.agent")}
              help={t("field.agentHelp")}
              {...issueProps(issues.get("agent"))}
            >
              {(ids) => (
                <Combobox
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  mono
                  value={fields.agent}
                  placeholder="general-purpose"
                  options={AGENTS.map((value) => ({ value, label: value }))}
                  creatable={(query) => (query.trim() === "" ? null : query.trim())}
                  labelOf={(value) => value}
                  onChange={(value) => set(withField(state, "agent", value))}
                />
              )}
            </Field>
          </Anchor>
          <Anchor field="background">
            <Switch
              checked={fields.background !== false}
              label={t("field.background")}
              description={t("field.backgroundHelp")}
              onChange={(on) => set(withField(state, "background", on ? null : false))}
            />
            {lineOf(issues.get("background")) === undefined ? null : (
              <div className="mt-1 text-small text-warning">{lineOf(issues.get("background"))}</div>
            )}
          </Anchor>
        </div>
      ) : null}
      <Anchor field="shell">
        <Field label={t("field.shell")} help={t("field.shellHelp")}>
          {(ids) => (
            <Select
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={fields.shell ?? ABSENT}
              options={[
                { value: ABSENT, label: t("field.shellDefault") },
                { value: "bash", label: "bash" },
                { value: "powershell", label: "powershell" },
              ]}
              onChange={(value) => set(withField(state, "shell", value === ABSENT ? null : value))}
            />
          )}
        </Field>
      </Anchor>
    </div>
  )
}

// ── Tools, activation ────────────────────────────────────────────────────────────────────────

export const ToolsSection = ({ state, set, issues }: SectionProps) => {
  const t = useT(SkillsMessages)
  const { fields } = state
  return (
    <div className="flex flex-col gap-5">
      <Anchor field="allowedTools">
        <Field
          label={t("field.allowedTools")}
          help={t("field.allowedToolsHelp")}
          {...issueProps(issues.get("allowedTools"))}
        >
          {(ids) => (
            <ListField
              id={ids.id}
              aria-describedby={ids.describedBy}
              mono
              value={fields.allowedTools ?? []}
              placeholder="Bash(git add *)"
              onChange={(next) => set(withField(state, "allowedTools", next))}
            />
          )}
        </Field>
      </Anchor>
      <Anchor field="disallowedTools">
        <Field label={t("field.disallowedTools")} help={t("field.disallowedToolsHelp")}>
          {(ids) => (
            <ListField
              id={ids.id}
              aria-describedby={ids.describedBy}
              mono
              value={fields.disallowedTools ?? []}
              placeholder="WebFetch"
              onChange={(next) => set(withField(state, "disallowedTools", next))}
            />
          )}
        </Field>
      </Anchor>
    </div>
  )
}

export const ActivationSection = ({ state, set }: SectionProps) => {
  const t = useT(SkillsMessages)
  return (
    <Anchor field="paths">
      <Field label={t("field.paths")} help={t("field.pathsHelp")}>
        {(ids) => (
          <ListField
            id={ids.id}
            aria-describedby={ids.describedBy}
            mono
            value={state.fields.paths ?? []}
            placeholder="src/**/*.ts"
            onChange={(next) => set(withField(state, "paths", next))}
          />
        )}
      </Field>
    </Anchor>
  )
}

// ── Advanced ─────────────────────────────────────────────────────────────────────────────────

export const AdvancedSection = ({
  state,
  set,
  issues,
  unknown,
  hooksError,
}: SectionProps & {
  readonly unknown: ReadonlyArray<UnknownField>
  readonly hooksError: string | null
}) => {
  const t = useT(SkillsMessages)
  const { fields } = state
  const metadata = fields.metadata ?? []
  const setMetadata = (next: SkillFields["metadata"]) => set(withField(state, "metadata", next))
  return (
    <div className="flex flex-col gap-5">
      <Anchor field="hooks">
        <Field
          label={t("field.hooks")}
          help={t("field.hooksHelp")}
          error={
            hooksError === null
              ? lineOf(issues.get("hooks"))
              : t("issue.invalidHooks", { reason: hooksError })
          }
        >
          {(ids) => (
            <Textarea
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              mono
              autosize={{ minRows: 3, maxRows: 16 }}
              value={fields.hooks ?? ""}
              placeholder={
                "PostToolUse:\n  - matcher: Edit\n    hooks:\n      - type: command\n        command: ./check.sh"
              }
              onChange={(event) => set(withField(state, "hooks", event.target.value))}
            />
          )}
        </Field>
      </Anchor>
      <Anchor field="metadata">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-small font-medium text-primary">
            {t("field.metadata")}
          </legend>
          {metadata.map((row, index) => (
            <div key={index} className="flex items-center gap-2">
              <Input
                aria-label={t("field.metadataKey")}
                className="font-mono"
                value={row.key}
                placeholder="author"
                onChange={(event) =>
                  setMetadata(
                    metadata.map((one, at) =>
                      at === index ? { ...one, key: event.target.value } : one,
                    ),
                  )
                }
              />
              <Input
                aria-label={t("field.metadataValue")}
                value={row.value}
                onChange={(event) =>
                  setMetadata(
                    metadata.map((one, at) =>
                      at === index ? { ...one, value: event.target.value } : one,
                    ),
                  )
                }
              />
              <IconButton
                icon={X}
                label={t("field.metadataRemove")}
                onClick={() => setMetadata(metadata.filter((_, at) => at !== index))}
              />
            </div>
          ))}
          <div>
            <Button
              variant="ghost"
              size="sm"
              icon={Plus}
              onClick={() => setMetadata([...metadata, { key: "", value: "" }])}
            >
              {t("field.metadataAdd")}
            </Button>
          </div>
        </fieldset>
      </Anchor>
      <Anchor field="license">
        <Field label={t("field.license")}>
          {(ids) => (
            <Input
              id={ids.id}
              value={fields.license ?? ""}
              placeholder="MIT"
              onChange={(event) => set(withField(state, "license", event.target.value))}
            />
          )}
        </Field>
      </Anchor>
      <Anchor field="compatibility">
        <Field
          label={t("field.compatibility")}
          help={t("field.compatibilityHelp")}
          labelAside={
            <Counter count={(fields.compatibility ?? "").length} max={COMPATIBILITY_MAX} />
          }
        >
          {(ids) => (
            <Textarea
              id={ids.id}
              aria-describedby={ids.describedBy}
              autosize={{ minRows: 2, maxRows: 6 }}
              value={fields.compatibility ?? ""}
              onChange={(event) => set(withField(state, "compatibility", event.target.value))}
            />
          )}
        </Field>
      </Anchor>
      {unknown.length === 0 ? null : (
        <div className="flex flex-col gap-1.5">
          <span className="text-small font-medium text-primary">{t("field.unknown")}</span>
          <span className="text-small text-secondary">{t("field.unknownHelp")}</span>
          <pre className="m-0 rounded-lg bg-sunken px-3 py-2 font-mono text-[12px] whitespace-pre-wrap text-secondary">
            {unknown.map((one) => `${one.key}: ${one.yaml}`).join("\n")}
          </pre>
        </div>
      )}
    </div>
  )
}
