import { useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, Checkbox, EmptyState, ErrorState, SkeletonText } from "@daive/sdk/ui"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Info, ShieldAlert, TriangleAlert, X } from "lucide-react"
import { useMemo } from "react"
import { ScriptMessages } from "../../../messages.ts"
import { writesIssues } from "../../../shared/issues.ts"
import { writesOf } from "../../../shared/script.ts"
import { functionsAtom, scriptModulesAtom } from "../../data/scripts.ts"
import { summaryOf } from "../../model/library.ts"
import { undeclaredWritesOf, withWrite, writeGroupsOf } from "../../model/writes.ts"
import { IssueLines, type PaneProps } from "./shared.tsx"

/**
 * Writes: the functions that write the script may call without asking me, by what they do,
 * grouped by plugin, each a box to tick in `writes` of `script.json`. Above them, what approving
 * them means; a name it declares that this Daive does not offer as a write, with its issue and a
 * way to take it out; and the writes its code imports without declaring them, which will ask.
 */
export const WritesPane = ({ draft, change }: PaneProps) => {
  const t = useT(ScriptMessages)
  const text = useText()
  const modules = useAtomValue(scriptModulesAtom)
  const refresh = useAtomRefresh(scriptModulesAtom)
  const functions = useAtomValue(functionsAtom)
  const declared = writesOf(draft.file)
  const groups = useMemo(
    () => (AsyncResult.isSuccess(modules) ? writeGroupsOf(modules.value) : []),
    [modules],
  )
  const offered = new Set(groups.flatMap((group) => group.writes.map((one) => one.function)))
  const issues = AsyncResult.isSuccess(functions) ? writesIssues(draft.file, functions.value) : []
  const strays = declared.filter((id) => !offered.has(id))
  const undeclared = useMemo(
    () =>
      AsyncResult.isSuccess(modules)
        ? undeclaredWritesOf(draft.code, draft.file, modules.value)
        : [],
    [draft.code, draft.file, modules],
  )
  const asking = new Set(undeclared.map((one) => one.function))
  const set = (id: string, on: boolean) =>
    change((current) => ({ ...current, file: withWrite(current.file, id, on) }))

  return (
    <div className="flex flex-col gap-5">
      <Banner tone="info" icon={Info}>
        {t("writes.approval")}
      </Banner>
      {strays.length === 0 ? null : (
        <ul className="flex flex-col gap-2" aria-label={t("writes.strays")}>
          {strays.map((id) => {
            const index = (draft.file.writes ?? []).indexOf(id)
            const here = issues.filter((issue) => issue.at === `writes.${index}`)
            return (
              <li
                key={id}
                className="flex items-start gap-2.5 rounded-lg border border-danger-line bg-danger-soft px-3 py-2"
              >
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-small">
                  <code className="font-mono text-mono-sm text-primary">{id}</code>
                  {here.length === 0 ? null : (
                    <span className="text-danger">
                      <IssueLines issues={here} />
                    </span>
                  )}
                </span>
                <Button variant="ghost" size="sm" icon={X} onClick={() => set(id, false)}>
                  {t("writes.takeOut")}
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      {undeclared.length === 0 ? null : (
        <p className="flex items-start gap-1.5 text-small text-waiting">
          <ShieldAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {t("writes.undeclared", {
            count: undeclared.length,
            names: undeclared.map((one) => one.name).join(", "),
          })}
        </p>
      )}
      {AsyncResult.isFailure(modules) ? (
        <ErrorState size="section" title={t("writes.failed")} onRetry={refresh} />
      ) : !AsyncResult.isSuccess(modules) ? (
        <div role="status" aria-label={t("writes.loading")}>
          <SkeletonText lines={5} />
        </div>
      ) : groups.length === 0 ? (
        <EmptyState
          size="inline"
          icon={ShieldAlert}
          title={t("writes.none")}
          description={t("writes.noneDescription")}
        />
      ) : (
        groups.map(({ module, writes }) => (
          <section key={module.plugin} className="flex flex-col gap-2.5">
            <h3 className="flex items-baseline gap-2 font-medium text-primary text-small">
              {module.name}
              <code className="font-mono text-caption text-tertiary">{module.specifier}</code>
            </h3>
            <ul className="flex flex-col gap-3">
              {writes.map((one) => {
                const summary = summaryOf(one.description)
                return (
                  <li key={one.function}>
                    <Checkbox
                      checked={declared.includes(one.function)}
                      onChange={(on) => set(one.function, on)}
                      label={text(one.label)}
                      description={
                        <span className="flex flex-col gap-0.5">
                          {summary === "" ? null : <span>{summary}</span>}
                          <span className="flex flex-wrap items-center gap-x-2">
                            <code className="font-mono text-caption text-tertiary">
                              {one.function}
                            </code>
                            {asking.has(one.function) ? (
                              <span className="flex items-center gap-1 text-caption text-waiting">
                                <ShieldAlert aria-hidden className="size-3" />
                                {t("writes.importedAsks")}
                              </span>
                            ) : null}
                          </span>
                        </span>
                      }
                    />
                  </li>
                )
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  )
}
