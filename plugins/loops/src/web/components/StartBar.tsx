import { useT } from "@daive/sdk/i18n/react"
import { Button, TwoStepButton } from "@daive/sdk/ui"
import { CircleCheck, CircleDashed, Play, RotateCcw, Save, TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"
import { LoopsMessages } from "../../messages.ts"

/**
 * The bar at the foot of a loop's form, always in view: Previous, where the form stands, then
 * Discard, Next, Save it and « Start the loop ». The SDK's `FormActionBar` has one act, saving;
 * here starting is the main one, and saving beside it.
 */
export const StartBar = ({
  kept,
  dirty,
  missing,
  failure,
  pending,
  onShowMissing,
  onDiscard,
  onSave,
  onStart,
  previous,
  next,
  acts,
}: {
  /** The form of a loop I keep. */
  readonly kept: boolean
  /** Something typed is neither saved nor started. */
  readonly dirty: boolean
  /** How many fields are to fill in or fix. */
  readonly missing: number
  /** Why the last start or save was refused. */
  readonly failure: ReactNode
  readonly pending: "start" | "save" | null
  readonly onShowMissing: () => void
  readonly onDiscard: () => void
  readonly onSave: () => void
  readonly onStart: () => void
  /** The moves between the steps of the form. */
  readonly previous: ReactNode
  readonly next: ReactNode
  /** Whether it offers to start and to save: a new loop's last step; `⌘↵` and `⌘S` act anywhere. */
  readonly acts: boolean
}) => {
  const t = useT(LoopsMessages)
  const status =
    failure !== null ? (
      <span role="alert" className="flex items-start gap-2 text-danger">
        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span className="min-w-0 break-words">{failure}</span>
      </span>
    ) : missing > 0 ? (
      <button
        type="button"
        onClick={onShowMissing}
        className="flex items-center gap-2 rounded-sm text-secondary hover:underline focus-visible:outline-2 focus-visible:outline-focus"
      >
        <CircleDashed aria-hidden className="size-4 shrink-0" />
        {t("bar.toFix", { n: missing })}
      </button>
    ) : kept && dirty ? (
      <span className="flex items-center gap-2 text-primary">
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-waiting-dot" />
        {t("bar.unsaved")}
      </span>
    ) : (
      <span className="flex items-center gap-2 text-success">
        <CircleCheck aria-hidden className="size-4 shrink-0" />
        {t(kept ? "bar.kept" : "bar.ready")}
      </span>
    )
  return (
    <div className="sticky bottom-4 z-20 pt-3">
      <div
        data-testid="loop-start-bar"
        className="@container flex flex-wrap items-center gap-3 rounded-2xl border border-default/80 bg-overlay/90 px-4 py-3 text-body shadow-md backdrop-blur-md"
      >
        {previous}
        <div className="order-first min-w-0 flex-1 basis-full @[760px]:order-none @[760px]:basis-0">
          {status}
        </div>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          {dirty ? (
            <TwoStepButton
              size="md"
              icon={RotateCcw}
              label={t("bar.discard")}
              confirmLabel={t("bar.discardSure")}
              windowMs={4000}
              onConfirm={onDiscard}
            />
          ) : null}
          {next}
          {acts ? (
            <>
              <Button
                icon={Save}
                shortcut="Mod+S"
                pending={pending === "save"}
                disabled={(kept && !dirty) || pending === "start"}
                onClick={onSave}
              >
                {t(kept ? "bar.saveChanges" : "bar.save")}
              </Button>
              <Button
                variant="primary"
                icon={Play}
                shortcut="Mod+Enter"
                showShortcut
                pending={pending === "start"}
                disabledReason={kept && dirty ? t("bar.saveFirst") : undefined}
                onClick={onStart}
              >
                {t("bar.start")}
              </Button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}
