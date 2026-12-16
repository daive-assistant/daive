import { CircleExclamationPoint, KeyRound, Trash2 } from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { RelativeTime } from "../data/RelativeTime.tsx"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { ConfirmDialog } from "../overlay/ConfirmDialog.tsx"
import { InlineStatus } from "../overlay/InlineStatus.tsx"
import { Button } from "../primitives/Button.tsx"
import { Input } from "../primitives/Input.tsx"

/** What the web knows of a secret: never its value (CONTRACTS `SecretStatus`). */
export interface SecretStatusLike {
  readonly set: boolean
  /** Its last characters ("4f2a"); null for a short secret. */
  readonly hint: string | null
  readonly updatedAt: number | null
}

export interface SecretFieldProps {
  readonly status: SecretStatusLike
  /** Stores the value; the field empties after. A rejection shows under the field. */
  readonly onSave: (value: string) => Promise<void>
  /** Forgets it, after a confirmation. */
  readonly onClear: () => Promise<void>
  /** Without an ellipsis: "Paste the token". */
  readonly placeholder?: string | undefined
  /** The question and consequences before clearing: "Clear the GitLab token?". */
  readonly clearTitle?: ReactNode
  readonly clearBody?: ReactNode
  /** What to say when saving or clearing fails (default: a generic sentence). */
  readonly describeError?: ((cause: unknown) => ReactNode) | undefined
  readonly disabled?: boolean | undefined
  readonly id?: string | undefined
  readonly "aria-label"?: string | undefined
  readonly "aria-describedby"?: string | undefined
  readonly className?: string | undefined
}

/**
 * A secret: pasted in a password field with its own explicit Save, never shown again.
 * Once set it reads "Set · ends with 4f2a", with [Remplacer] and [Effacer].
 */
export const SecretField = ({
  status,
  onSave,
  onClear,
  placeholder,
  clearTitle,
  clearBody,
  describeError,
  disabled = false,
  id,
  className,
  ...aria
}: SecretFieldProps) => {
  const t = useT(ComponentsMessages)
  const [value, setValue] = useState("")
  const [replacing, setReplacing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<ReactNode>(null)
  const [justSaved, setJustSaved] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const input = useRef<HTMLInputElement | null>(null)
  const errorId = `${id ?? "secret"}-error`

  useEffect(() => {
    if (replacing) input.current?.focus()
  }, [replacing])

  const save = async () => {
    if (value === "" || saving) return
    setSaving(true)
    setError(null)
    try {
      await onSave(value)
      setValue("")
      setReplacing(false)
      setJustSaved(true)
    } catch (cause) {
      setError(describeError?.(cause) ?? t("failedGeneric"))
    } finally {
      setSaving(false)
    }
  }

  const describedBy = [aria["aria-describedby"], error === null ? null : errorId]
    .filter((part) => part !== null && part !== undefined)
    .join(" ")

  const editing = !status.set || replacing
  return (
    <div className={cx("flex min-w-0 flex-col gap-1.5", className)}>
      {editing ? (
        <div className="flex gap-2">
          <Input
            ref={input}
            id={id}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={value}
            disabled={disabled || saving}
            placeholder={placeholder ?? t("secretPlaceholder")}
            invalid={error !== null}
            aria-label={aria["aria-label"]}
            aria-describedby={describedBy === "" ? undefined : describedBy}
            leading={<KeyRound aria-hidden />}
            onChange={(event) => {
              setValue(event.target.value)
              setJustSaved(false)
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                void save()
              } else if (event.key === "Escape" && replacing) {
                event.preventDefault()
                event.stopPropagation()
                setValue("")
                setReplacing(false)
              }
            }}
            className="min-w-0 flex-1 [&_input]:font-mono [&_input]:placeholder:font-sans"
          />
          {replacing ? (
            <Button
              variant="ghost"
              onClick={() => {
                setValue("")
                setReplacing(false)
                setError(null)
              }}
              disabled={saving}
            >
              {t("cancel")}
            </Button>
          ) : null}
          <Button
            variant="primary"
            pending={saving}
            disabledReason={value === "" && !disabled ? t("secretEmpty") : undefined}
            disabled={disabled}
            onClick={save}
          >
            {t("save")}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <div
            id={id}
            className={cx(
              "flex h-control-md min-w-0 flex-1 items-center gap-2 rounded-md border border-subtle bg-sunken px-2.5",
              "text-body text-primary",
            )}
          >
            <KeyRound aria-hidden className="size-4 shrink-0 text-success-dot" />
            <span className="truncate">
              {t("secretSet")}
              {status.hint === null ? null : (
                <>
                  {" · "}
                  {t("secretEndsWith")} <span className="font-mono text-mono">{status.hint}</span>
                </>
              )}
            </span>
            {status.updatedAt === null ? null : (
              <span className="ml-auto shrink-0 text-small text-tertiary">
                <RelativeTime at={status.updatedAt} />
              </span>
            )}
          </div>
          <InlineStatus state={justSaved ? "saved" : "idle"} />
          <Button onClick={() => setReplacing(true)} disabled={disabled}>
            {t("replace")}
          </Button>
          <Button
            variant="danger"
            icon={Trash2}
            onClick={() => setConfirming(true)}
            disabled={disabled}
          >
            {t("clear")}
          </Button>
        </div>
      )}
      {error === null ? null : (
        <p id={errorId} role="alert" className="flex items-start gap-1.5 text-small text-danger">
          <CircleExclamationPoint aria-hidden className="mt-px size-3.5 shrink-0" />
          {error}
        </p>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={clearTitle ?? t("clearSecretTitle")}
        body={clearBody ?? t("clearSecretBody")}
        confirmLabel={t("clear")}
        tone="danger"
        onConfirm={onClear}
        describeError={describeError}
      />
    </div>
  )
}
