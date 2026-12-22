import { Check, RotateCcw, TriangleExclamationPoint } from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { isMac } from "../internal/platform.ts"
import { ComponentsMessages } from "../messages.ts"
import { Button } from "../primitives/Button.tsx"

/** Between the moves of a wizard, the status takes a line of its own where all do not fit. */
const STEPPED_STATUS = "order-first basis-full @[640px]:order-none @[640px]:basis-0"

/** How long the second click of "Discard" is awaited. */
const CONFIRM_DELAY_MS = 4000

export interface FormActionBarProps {
  /** Something typed is not saved. */
  readonly dirty: boolean
  readonly onSave: () => void
  /** Puts the saved values back; a second click within 4 s confirms it. */
  readonly onDiscard: () => void
  readonly pending?: boolean | undefined
  /** Why the last save failed. */
  readonly error?: ReactNode
  /** Why it cannot be saved now (a field to fix): the button says it. */
  readonly disabledReason?: ReactNode
  readonly saveLabel?: ReactNode
  /** Issues to fix before saving: "3 problems to fix", a click shows the first one. */
  readonly issueCount?: number | undefined
  readonly onShowIssues?: (() => void) | undefined
  /** Shown while nothing changed: what a new one needs ("A name and instructions are enough"). */
  readonly idleHint?: ReactNode
  /**
   * The bar stays while nothing changed (a guided editor, where it also closes); by default it
   * shows only with unsaved changes. Kept, it floats only with something to save or a button of
   * its own (`actions`, `closeHref`); otherwise it rests at the foot of the form.
   */
  readonly persistent?: boolean | undefined
  /** "Close", back to the list: a link before the save button. */
  readonly closeHref?: string | undefined
  readonly closeLabel?: ReactNode
  /** More buttons before "Close" ("Run"). */
  readonly actions?: ReactNode
  /** Back to the step before, in a `Wizard`: first on the left. */
  readonly previous?: ReactNode
  /** On to the next step, in a `Wizard`: last before the save button. */
  readonly next?: ReactNode
  /**
   * `false` leaves the save button out: a wizard that creates, before its last step, where "Next"
   * is what to do. `Mod+S` still saves.
   */
  readonly showSave?: boolean | undefined
  /** Saving needs no change (a new one, created as it stands): the button stays enabled. */
  readonly saveWhenClean?: boolean | undefined
  /** `form`: as wide as a `Form` (640 px); `full`: the column's width (a guided editor). */
  readonly width?: "form" | "full" | undefined
  readonly className?: string | undefined
}

/**
 * The bar at the bottom of a form, v0's: sticky, translucent and blurred, what is pending on the
 * left (an error, the issues to fix, a pulsing amber dot while changes are not saved), then
 * [Discard] [actions] [Close] [✓ Save ⌘S], and a wizard's moves at both ends: [Previous] before
 * all, [Next] before Save. `Mod+S` saves from
 * anywhere on the page while it has changes.
 */
export const FormActionBar = ({
  dirty,
  onSave,
  onDiscard,
  pending = false,
  error,
  disabledReason,
  saveLabel,
  issueCount = 0,
  onShowIssues,
  idleHint,
  persistent = false,
  closeHref,
  closeLabel,
  actions,
  previous,
  next,
  showSave = true,
  saveWhenClean = false,
  width = "form",
  className,
}: FormActionBarProps) => {
  const t = useT(ComponentsMessages)
  const save = useRef(onSave)
  save.current = onSave
  const blocked = disabledReason !== undefined && disabledReason !== null && disabledReason !== ""
  const [confirming, setConfirming] = useState(false)
  useEffect(() => {
    if (!confirming) return
    const timeout = setTimeout(() => setConfirming(false), CONFIRM_DELAY_MS)
    return () => clearTimeout(timeout)
  }, [confirming])
  useEffect(() => {
    if (!dirty) setConfirming(false)
  }, [dirty])
  useEffect(() => {
    if (!dirty) return
    const onKey = (event: KeyboardEvent) => {
      const mod = isMac() ? event.metaKey : event.ctrlKey
      if (!mod || (event.key !== "s" && event.key !== "S")) return
      // Always keep the browser's "save page" away; a `Form` that saved already marked it.
      const handled = event.defaultPrevented
      event.preventDefault()
      if (!handled && !pending && !blocked) save.current()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [dirty, pending, blocked])
  if (!dirty && !persistent) return null
  const hasError = error !== undefined && error !== null && error !== false
  const status = hasError ? (
    <span role="alert" className="flex min-w-0 items-start gap-2 text-danger">
      <TriangleExclamationPoint aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0">{error}</span>
    </span>
  ) : issueCount > 0 ? (
    onShowIssues === undefined ? (
      <span className="flex items-center gap-2 text-danger">
        <TriangleExclamationPoint aria-hidden className="size-4 shrink-0" />
        {t("issuesToFix", { n: issueCount })}
      </span>
    ) : (
      <button
        type="button"
        onClick={onShowIssues}
        className={cx("flex items-center gap-2 rounded-sm text-danger hover:underline", focusRing)}
      >
        <TriangleExclamationPoint aria-hidden className="size-4 shrink-0" />
        {t("issuesToFix", { n: issueCount })}
      </button>
    )
  ) : dirty ? (
    <span className="flex items-center gap-2 text-primary">
      <span aria-hidden className="relative flex size-2">
        <span className="absolute inline-flex size-full rounded-full bg-waiting-dot opacity-60 motion-safe:animate-ping" />
        <span className="relative inline-flex size-2 rounded-full bg-waiting-dot" />
      </span>
      {t("unsaved")}
    </span>
  ) : (
    <span className="text-secondary">{idleHint ?? t("unchanged")}</span>
  )
  // A calm bar with nothing to do ("No changes") stays at the foot of the form, in its
  // place: it floats over the fields only once there is something to save, or a button to reach.
  const stepped = (previous ?? next ?? null) !== null
  const floats =
    dirty ||
    hasError ||
    issueCount > 0 ||
    pending ||
    saveWhenClean ||
    actions !== undefined ||
    stepped ||
    closeHref !== undefined
  return (
    <div
      className={cx(
        floats ? "sticky bottom-4 z-20 pt-3" : "pt-3",
        width === "form" && "w-full max-w-[640px]",
        className,
      )}
    >
      <section
        aria-label={dirty ? t("unsaved") : t("formActions")}
        className={cx(
          "@container flex flex-wrap items-center gap-3 rounded-2xl border border-default/80 bg-overlay/90 px-4 py-3",
          "text-body shadow-md backdrop-blur-md",
          dirty && "motion-safe:animate-toast-in",
        )}
      >
        {previous}
        <div className={cx("min-w-0 flex-1", stepped && STEPPED_STATUS)}>{status}</div>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          {dirty ? (
            <Button
              variant={confirming ? "danger-solid" : "ghost"}
              icon={RotateCcw}
              disabled={pending}
              onClick={() => {
                if (!confirming) {
                  setConfirming(true)
                  return
                }
                setConfirming(false)
                onDiscard()
              }}
            >
              {confirming ? t("confirmDiscardChanges") : t("discardChanges")}
            </Button>
          ) : null}
          {actions}
          {closeHref === undefined ? null : (
            <Button variant="secondary" href={closeHref}>
              {closeLabel ?? t("close")}
            </Button>
          )}
          {next}
          {showSave ? (
            <Button
              variant="primary"
              icon={Check}
              pending={pending}
              shortcut="Mod+S"
              showShortcut
              disabled={!dirty && !saveWhenClean}
              disabledReason={disabledReason}
              onClick={onSave}
            >
              {saveLabel ?? t("save")}
            </Button>
          ) : null}
        </div>
      </section>
    </div>
  )
}
