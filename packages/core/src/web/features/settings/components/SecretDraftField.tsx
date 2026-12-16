import { useT } from "@daive/sdk/i18n/react"
import {
  Button,
  ComponentsMessages,
  ConfirmDialog,
  InlineStatus,
  Input,
  RelativeTime,
  type SecretStatusLike,
} from "@daive/sdk/ui"
import { KeyRound, Trash2 } from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { SettingsWebMessages } from "../messages.ts"

export interface SecretDraftFieldProps {
  readonly status: SecretStatusLike
  /** What is pasted and not saved; the page holds it, so that "Save and test" saves it. */
  readonly draft: string
  readonly onDraftChange: (draft: string) => void
  /** Saves the draft; the page empties it on success, shows its error otherwise. */
  readonly onSave: () => Promise<void>
  /** Forgets the secret, after a confirmation. */
  readonly onClear: () => Promise<void>
  readonly pending?: boolean | undefined
  readonly placeholder?: string | undefined
  readonly clearTitle?: ReactNode
  readonly clearBody?: ReactNode
  readonly describeError?: ((cause: unknown) => ReactNode) | undefined
  readonly id?: string | undefined
  readonly "aria-describedby"?: string | undefined
  readonly invalid?: boolean | undefined
}

/**
 * `SecretField` with its value held by the page (a candidate for a controlled mode of the UI
 * library's `SecretField`). Same look and words: a password field with its own [Save], then
 * "Set · ends with 4f2a" with [Replace] and [Clear]. The page needs the value because "Save and
 * test" saves a pasted secret too.
 */
export const SecretDraftField = ({
  status,
  draft,
  onDraftChange,
  onSave,
  onClear,
  pending = false,
  placeholder,
  clearTitle,
  clearBody,
  describeError,
  id,
  invalid = false,
  ...aria
}: SecretDraftFieldProps) => {
  const t = useT(ComponentsMessages)
  const words = useT(SettingsWebMessages)
  const [replacing, setReplacing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const input = useRef<HTMLInputElement | null>(null)
  const editing = !status.set || replacing || draft !== ""

  useEffect(() => {
    if (replacing) input.current?.focus()
  }, [replacing])

  const save = async () => {
    if (draft.trim() === "" || pending) return
    try {
      await onSave()
      setReplacing(false)
      setJustSaved(true)
    } catch {
      // The page says why, under the field.
    }
  }

  const cancel = () => {
    onDraftChange("")
    setReplacing(false)
  }

  if (editing) {
    return (
      <div className="flex gap-2">
        <Input
          ref={input}
          id={id}
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          disabled={pending}
          placeholder={placeholder ?? t("secretPlaceholder")}
          invalid={invalid}
          aria-describedby={aria["aria-describedby"]}
          leading={<KeyRound aria-hidden />}
          onChange={(event) => {
            onDraftChange(event.target.value)
            setJustSaved(false)
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              void save()
            } else if (event.key === "Escape" && status.set) {
              event.preventDefault()
              event.stopPropagation()
              cancel()
            }
          }}
          className="min-w-0 flex-1 [&_input]:font-mono [&_input]:placeholder:font-sans"
        />
        {status.set ? (
          <Button variant="ghost" onClick={cancel} disabled={pending}>
            {t("cancel")}
          </Button>
        ) : null}
        <Button
          variant="primary"
          pending={pending}
          disabledReason={draft.trim() === "" ? t("secretEmpty") : undefined}
          onClick={() => void save()}
        >
          {t("save")}
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        id={id}
        aria-describedby={aria["aria-describedby"]}
        className="flex h-control-md min-w-0 flex-1 items-center gap-2 rounded-md border border-subtle bg-sunken px-2.5 text-body text-primary"
      >
        <KeyRound aria-hidden className="size-4 shrink-0 text-success-dot" />
        <span className="truncate">
          {words("secretSet")}
          {status.hint === null ? null : (
            <>
              {" · "}
              {words("secretEndsWith")} <span className="font-mono text-mono">{status.hint}</span>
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
      <Button onClick={() => setReplacing(true)}>{t("replace")}</Button>
      <Button variant="danger" icon={Trash2} onClick={() => setConfirming(true)}>
        {t("clear")}
      </Button>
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
