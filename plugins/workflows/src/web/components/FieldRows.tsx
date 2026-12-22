import { useT } from "@daive/sdk/i18n/react"
import { Banner, Button, Field, IconButton, Input } from "@daive/sdk/ui"
import { ChevronDown, Trash2, TriangleAlert } from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import type { Readers } from "../../shared/refs.ts"
import { type FormOf, nameProblem, typedName } from "../model/fields.ts"
import { useStepTitle } from "./canvasNodes.ts"

/** A list of rows of the panel: one bordered box, a line between them. */
export const ROWS =
  "flex min-w-0 flex-col divide-y divide-subtle rounded-lg border border-default empty:hidden"

/** What reads a value, in words: `“Fix it”, “Post”, the output report`. */
export const useReaderWords = (): ((readers: Readers) => {
  readonly count: number
  readonly what: string
}) => {
  const t = useT(WorkflowsMessages)
  const titleIn = useStepTitle()
  return ({ steps, outputs }) => ({
    count: steps.length + outputs.length,
    what: [
      ...steps.map((step) => `“${titleIn(step)}”`),
      ...outputs.map((name) => t("fields.output", { name })),
    ].join(", "),
  })
}

/** Before something that is read goes: what reads it, and my yes. */
export const StillRead = ({
  readers,
  onRemove,
  onKeep,
}: {
  readonly readers: Readers
  readonly onRemove: () => void
  readonly onKeep: () => void
}) => {
  const t = useT(WorkflowsMessages)
  const words = useReaderWords()(readers)
  return (
    <Banner
      tone="warning"
      icon={TriangleAlert}
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onKeep}>
            {t("fields.keep")}
          </Button>
          <Button variant="danger" size="sm" onClick={onRemove}>
            {t("fields.removeIt")}
          </Button>
        </>
      }
    >
      {t("fields.stillRead", words)}
    </Banner>
  )
}

/**
 * One field in a list: its name, its label and its type on a line, its settings under it once
 * opened. Removing one that is read says by what, and asks.
 */
export const FieldRow = ({
  name,
  label,
  type,
  open,
  onToggle,
  invalid,
  readers,
  onRemove,
  children,
}: {
  readonly name: string
  readonly label?: string | undefined
  readonly type: string
  readonly open: boolean
  readonly onToggle: () => void
  readonly invalid: boolean
  readonly readers: Readers
  readonly onRemove: () => void
  readonly children: ReactNode
}) => {
  const t = useT(WorkflowsMessages)
  const [asking, setAsking] = useState(false)
  const read = readers.steps.length + readers.outputs.length > 0
  return (
    <li className="flex min-w-0 flex-col" data-field={name}>
      <div className="flex items-center gap-1 pr-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-md pl-2.5 text-left transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        >
          <ChevronDown
            aria-hidden
            className={`size-3.5 shrink-0 text-tertiary transition-transform duration-fast ${open ? "" : "-rotate-90"}`}
          />
          <code className="max-w-[55%] shrink-0 truncate font-mono text-mono-sm text-tint-violet-fg">
            {name}
          </code>
          <span className="min-w-0 flex-1 truncate text-small text-secondary">
            {label === name ? null : label}
          </span>
          {invalid ? (
            <TriangleAlert
              role="img"
              aria-label={t("fields.wrong")}
              className="size-3.5 shrink-0 text-danger"
            />
          ) : null}
          <span className="shrink-0 pr-1 text-small text-tertiary">{type}</span>
        </button>
        <IconButton
          icon={Trash2}
          size="sm"
          label={t("fields.remove", { name })}
          onClick={() => (read ? setAsking(true) : onRemove())}
        />
      </div>
      {asking && read ? (
        <div className="px-2.5 pb-2.5">
          <StillRead
            readers={readers}
            onKeep={() => setAsking(false)}
            onRemove={() => {
              setAsking(false)
              onRemove()
            }}
          />
        </div>
      ) : null}
      {open ? <div className="flex min-w-0 flex-col gap-3 px-2.5 pt-1 pb-3">{children}</div> : null}
    </li>
  )
}

/**
 * The name of a field, kept once I leave it (or press `↵`): one change, with whatever reads it
 * following. `Esc` gives back the name it had; so does leaving a name it cannot take.
 */
export const NameField = ({
  name,
  others,
  form,
  focused,
  help,
  onRename,
}: {
  readonly name: string
  readonly others: ReadonlyArray<string>
  readonly form: FormOf | "outputs"
  /** Just added: its name is ready to be typed over. */
  readonly focused: boolean
  readonly help?: ReactNode
  readonly onRename: (name: string) => void
}) => {
  const t = useT(WorkflowsMessages)
  const [held, setHeld] = useState({ name, typed: name })
  // Renamed from elsewhere (undone, applied from the JSON): read again.
  if (held.name !== name) setHeld({ name, typed: name })
  const input = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (focused) input.current?.select()
  }, [focused])
  const problem = nameProblem(held.typed, others, form)
  const commit = () => {
    if (problem === null && held.typed !== name) onRename(held.typed)
  }
  return (
    <Field
      label={t("fields.name")}
      help={help}
      error={problem === null || problem === "empty" ? undefined : t(`fields.name.${problem}`)}
    >
      {(ids) => (
        <Input
          ref={input}
          id={ids.id}
          aria-describedby={ids.describedBy}
          invalid={ids.invalid}
          size="sm"
          className="font-mono"
          spellCheck={false}
          autoComplete="off"
          value={held.typed}
          onChange={(event) => setHeld({ name, typed: typedName(event.target.value) })}
          onBlur={() => {
            commit()
            if (problem !== null) setHeld({ name, typed: name })
          }}
          // Caught on its way down: `Esc` gives the name back here before the panel takes it to
          // leave for the canvas; a shortcut (`⌘S`) finds the name already changed.
          onKeyDownCapture={(event) => {
            if (event.key === "Escape" && held.typed !== name) {
              event.preventDefault()
              setHeld({ name, typed: name })
            }
            if (event.key === "Enter" || event.key === "Meta" || event.key === "Control") commit()
          }}
        />
      )}
    </Field>
  )
}
