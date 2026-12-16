import { type ReactNode, useEffect, useRef, useState } from "react"
import { useT } from "../internal/i18n.tsx"
import { isMac } from "../internal/platform.ts"
import { ComponentsMessages } from "../messages.ts"
import { Button } from "../primitives/Button.tsx"
import { Banner } from "./Banner.tsx"
import { Dialog } from "./Dialog.tsx"

export interface ConfirmDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  /** The question, the object named: "Clear the GitLab token?". */
  readonly title: ReactNode
  /** The consequences, and what is safe. */
  readonly body?: ReactNode
  /** The verb, never "OK": "Clear". */
  readonly confirmLabel: ReactNode
  /** `danger`: a solid danger button, and the focus starts on Cancel. */
  readonly tone?: "default" | "danger" | undefined
  /** Runs on confirm; the dialog stays open with a spinner until it settles, closes on success. */
  readonly onConfirm: () => Promise<void> | void
  /** What to say when `onConfirm` fails (default: a generic sentence). */
  readonly describeError?: ((cause: unknown) => ReactNode) | undefined
}

/**
 * Asks before something that cannot be undone. `Mod+Enter` confirms; a failure is shown inside,
 * and the dialog stays open.
 */
export const ConfirmDialog = ({
  open,
  onOpenChange,
  title,
  body,
  confirmLabel,
  tone = "default",
  onConfirm,
  describeError,
}: ConfirmDialogProps) => {
  const t = useT(ComponentsMessages)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ReactNode>(null)
  const cancel = useRef<HTMLButtonElement & HTMLAnchorElement>(null)
  useEffect(() => {
    if (open) setError(null)
  }, [open])
  const confirm = async () => {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await onConfirm()
      onOpenChange(false)
    } catch (cause) {
      setError(describeError?.(cause) ?? t("failedGeneric"))
    } finally {
      setPending(false)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next)
      }}
      size="sm"
      title={title}
      initialFocus={tone === "danger" ? cancel : undefined}
      footer={
        <>
          <Button ref={cancel} onClick={() => onOpenChange(false)} disabled={pending}>
            {t("cancel")}
          </Button>
          <Button
            variant={tone === "danger" ? "danger-solid" : "primary"}
            pending={pending}
            shortcut="Mod+Enter"
            onClick={confirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Mod+Enter anywhere in the dialog confirms. */}
      <div
        className="flex flex-col gap-3"
        onKeyDown={(event) => {
          if (event.key === "Enter" && (isMac() ? event.metaKey : event.ctrlKey)) {
            event.preventDefault()
            void confirm()
          }
        }}
      >
        {body === undefined ? null : <div className="text-body text-secondary">{body}</div>}
        {error === null ? null : <Banner tone="danger">{error}</Banner>}
      </div>
    </Dialog>
  )
}
