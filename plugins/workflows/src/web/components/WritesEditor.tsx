import { type CatalogSnapshot, type Issue, issueText, variablesNamed } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, IssueList, SegmentedControl } from "@daive/sdk/ui"
import { causeTextOf, useHost } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import type { WorkflowDocument } from "../../shared/document.ts"
import { variablesUsed } from "../../shared/refs.ts"
import { documentDigest, needsApproval, withWrite, writesOf } from "../../shared/writes.ts"
import { approvalsAtom, approveWritesAtom } from "../data/atoms.ts"
import type { Change } from "./FieldsEditor.tsx"

/** Each write of the workflow's functions, asking me or allowed; and my approval, when it waits. */
export const WritesEditor = ({
  kept,
  document,
  catalog,
  issues,
  onChange,
}: {
  /** The workflow as it is kept, unchanged; `null`: my save will approve it. */
  readonly kept: string | null
  readonly document: WorkflowDocument
  readonly catalog: CatalogSnapshot
  readonly issues: ReadonlyArray<Issue>
  readonly onChange: Change
}) => {
  const t = useT(WorkflowsMessages)
  const text = useText()
  const host = useHost()
  const approvals = useAtomValue(approvalsAtom)
  const approve = useAtomSet(approveWritesAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const writes = writesOf(document, catalog)
  const waits =
    kept !== null &&
    AsyncResult.isSuccess(approvals) &&
    needsApproval(document, kept, approvals.value)
  // Of a workflow I approved, the variables it reads that I did not: its writes ask until I do.
  const variables = variablesNamed(
    catalog.variables,
    variablesUsed(
      document,
      catalog.variables.map((one) => one.name),
    ),
  ).filter((one) => !one.approved)
  const approveIt = async (name: string) => {
    setPending(true)
    const exit = await approve({ payload: { name, digest: documentDigest(document) } })
    setPending(false)
    if (Exit.isFailure(exit)) host.toast({ tone: "danger", title: causeTextOf(exit.cause) })
  }
  return (
    <div className="flex flex-col gap-3">
      {waits ? (
        <Banner
          tone="warning"
          actions={
            <Button size="sm" pending={pending} onClick={() => void approveIt(kept)}>
              {t("editor.writesApprove")}
            </Button>
          }
        >
          {t("editor.writesUnapproved")}
        </Banner>
      ) : null}
      {kept !== null && (document.writes ?? []).length > 0 && variables.length > 0 ? (
        <Banner tone="warning">
          {t("editor.writesVariables", { names: variables.map((one) => one.name).join(", ") })}
        </Banner>
      ) : null}
      {writes.length === 0 ? (
        <p className="text-small text-secondary">{t("editor.writesNone")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {writes.map((write) => {
            const label = write.info === null ? write.id : text(write.info.label)
            return (
              <li key={write.id} className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-col">
                  <span className="text-body text-primary">{label}</span>
                  <code className="truncate font-mono text-small text-secondary">{write.id}</code>
                </div>
                <SegmentedControl
                  size="sm"
                  aria-label={t("editor.writeOf", { write: label })}
                  value={write.allowed ? "allow" : "ask"}
                  options={[
                    { value: "ask", label: t("editor.writeAsks") },
                    { value: "allow", label: t("editor.writeAllowed") },
                  ]}
                  onChange={(value) =>
                    onChange((now) => withWrite(now, write.id, value === "allow"))
                  }
                />
              </li>
            )
          })}
        </ul>
      )}
      <IssueList
        issues={issues.map((issue, index) => <TextView key={index} text={issueText(issue)} />)}
      />
      <p className="text-small text-tertiary">{t("editor.writesCode")}</p>
    </div>
  )
}
