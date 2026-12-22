import type { VariableEntry } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, Button, SkeletonText, toast } from "@daive/sdk/ui"
import { causeTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { type Cause, Exit } from "effect"
import { Check, ShieldAlert } from "lucide-react"
import { lazy, Suspense, useState } from "react"
import { approveVariableAtom } from "../data/variables.ts"
import { VariablesWebMessages } from "../messages.ts"

const ValueDiff = lazy(() => import("./ValueDiff.tsx"))

/**
 * A value someone else wrote, or changed since my last yes: what it was, what it is, and « Approve »,
 * which is of the file as it shows here (refused when it moved since).
 */
export const ApproveBanner = ({ entry }: { readonly entry: VariableEntry }) => {
  const t = useT(VariablesWebMessages)
  const approve = useAtomSet(approveVariableAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<Cause.Cause<unknown> | null>(null)
  if (entry.document === null) return null
  const { approvedValue } = entry
  const { value } = entry.document
  const same = JSON.stringify(approvedValue) === JSON.stringify(value)
  return (
    <Banner
      tone="waiting"
      icon={ShieldAlert}
      actions={
        <Button
          variant="primary"
          size="sm"
          icon={Check}
          pending={pending}
          onClick={async () => {
            setPending(true)
            setFailure(null)
            const exit = await approve({ payload: { name: entry.name, base: entry.digest } })
            setPending(false)
            if (Exit.isFailure(exit)) return setFailure(exit.cause)
            toast({ tone: "success", icon: Check, title: t("approve.done", { name: entry.name }) })
          }}
        >
          {t("approve.action")}
        </Button>
      }
    >
      <div className="flex min-w-0 flex-col gap-2" data-testid="variable-to-approve">
        <span className="font-medium">{t("approve.title")}</span>
        <span>
          {t(
            approvedValue === null ? "approve.new" : same ? "approve.typeOnly" : "approve.changed",
          )}
        </span>
        {approvedValue === null || same ? null : (
          <Suspense fallback={<SkeletonText lines={3} />}>
            {/* Its own colors, not the banner's. */}
            <div className="min-w-0 text-primary">
              <ValueDiff before={approvedValue} after={value} />
            </div>
          </Suspense>
        )}
        <span className="text-secondary">{t("approve.until")}</span>
        {failure === null ? null : (
          <span role="alert" className="text-danger">
            <TextView text={causeTextOf(failure)} />
          </span>
        )}
      </div>
    </Banner>
  )
}
