import { ChevronDown, Trash2, TriangleAlert } from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { useT } from "../i18n/react.tsx"
import { Banner, Button, Field, IconButton, Input } from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"
import { nameProblem, typedName } from "./specs.ts"

/** A list of `FieldRow`s: one bordered box, a line between them. */
export const FIELD_ROWS =
  "flex min-w-0 flex-col divide-y divide-subtle rounded-lg border border-default bg-raised empty:hidden"

/** Before something that is read goes: what reads it, and my yes. */
export const StillRead = ({
  children,
  onRemove,
  onKeep,
}: {
  readonly children: ReactNode
  readonly onRemove: () => void
  readonly onKeep: () => void
}) => {
  const t = useT(SdkWebMessages)
  return (
    <Banner
      tone="warning"
      icon={TriangleAlert}
      actions={
        <>
          <Button variant="secondary" size="sm" onClick={onKeep}>
            {t("specs.keep")}
          </Button>
          <Button variant="danger" size="sm" onClick={onRemove}>
            {t("specs.removeIt")}
          </Button>
        </>
      }
    >
      {children}
    </Banner>
  )
}

export interface FieldRowProps {
  readonly name: string
  readonly label?: ReactNode
  /** Its type, in words. */
  readonly type: string
  readonly open: boolean
  readonly onToggle: () => void
  readonly invalid: boolean
  /** A sign beside its type, seen while it is closed. */
  readonly mark?: ReactNode
  /** Said before it goes, and my yes asked: what still reads it. `null`: it goes at once. */
  readonly stillRead?: string | null | undefined
  readonly onRemove: () => void
  /** Its place in the form (`inputs.0`), for what leads to it. */
  readonly at?: string | undefined
  /** What is wrong with it, shown open or not. */
  readonly problems?: ReactNode
  readonly children: ReactNode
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
  mark,
  stillRead = null,
  onRemove,
  at,
  problems,
  children,
}: FieldRowProps) => {
  const t = useT(SdkWebMessages)
  const [asking, setAsking] = useState(false)
  return (
    <li className="flex min-w-0 scroll-mt-6 flex-col" data-field={at ?? name}>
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
          <span className="min-w-0 flex-1 truncate text-small text-secondary">{label}</span>
          {invalid ? (
            <TriangleAlert
              role="img"
              aria-label={t("specs.wrong")}
              className="size-3.5 shrink-0 text-danger"
            />
          ) : null}
          {mark}
          <span className="max-w-[45%] shrink-0 truncate pr-1 text-small text-tertiary">
            {type}
          </span>
        </button>
        <IconButton
          icon={Trash2}
          size="sm"
          label={t("specs.remove", { name })}
          onClick={() => (stillRead === null ? onRemove() : setAsking(true))}
        />
      </div>
      {asking && stillRead !== null ? (
        <div className="px-2.5 pb-2.5">
          <StillRead
            onKeep={() => setAsking(false)}
            onRemove={() => {
              setAsking(false)
              onRemove()
            }}
          >
            {stillRead}
          </StillRead>
        </div>
      ) : null}
      {problems}
      {open ? (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset would take a legend drawn above
        <div
          role="group"
          aria-label={name}
          className="flex min-w-0 flex-col gap-3 px-2.5 pt-1 pb-3"
        >
          {children}
        </div>
      ) : null}
    </li>
  )
}

export interface NameFieldProps {
  readonly name: string
  readonly others: ReadonlyArray<string>
  readonly reserved?: ReadonlyArray<string> | undefined
  /** Any name an object may have; without it, an input's or an output's. */
  readonly free?: boolean | undefined
  /** Just added: its name is ready to be typed over. */
  readonly focused: boolean
  readonly help?: ReactNode
  readonly onRename: (name: string) => void
}

/**
 * The name of a field, kept once I leave it (or press `↵`): one change, with whatever reads it
 * following. `Esc` gives back the name it had; so does leaving a name it cannot take.
 */
export const NameField = ({
  name,
  others,
  reserved,
  free = false,
  focused,
  help,
  onRename,
}: NameFieldProps) => {
  const t = useT(SdkWebMessages)
  const [held, setHeld] = useState({ name, typed: name })
  // Renamed from elsewhere (undone, applied from the JSON): read again.
  if (held.name !== name) setHeld({ name, typed: name })
  const input = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (!focused) return
    input.current?.focus()
    input.current?.select()
  }, [focused])
  const problem = nameProblem(held.typed, others, reserved)
  const commit = () => {
    if (problem === null && held.typed !== name) onRename(held.typed)
  }
  return (
    <Field
      label={t("specs.name")}
      help={help}
      error={problem === null || problem === "empty" ? undefined : t(`specs.name.${problem}`)}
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
          onChange={(event) => {
            const typed = event.target.value
            setHeld({ name, typed: free ? typed.replace(/\s/g, "") : typedName(typed) })
          }}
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
