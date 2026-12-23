import { looksLikeSecretWrite } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Checkbox,
  EmptyState,
  ErrorState,
  Field,
  Input,
  SkeletonText,
} from "@daive/sdk/ui"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Info, Plus, ShieldAlert, TriangleAlert, X } from "lucide-react"
import { useMemo, useState } from "react"
import { ScriptMessages } from "../../../messages.ts"
import { writesIssues } from "../../../shared/issues.ts"
import { secretsOf, writesOf } from "../../../shared/script.ts"
import { functionsAtom, scriptModulesAtom } from "../../data/scripts.ts"
import { summaryOf } from "../../model/library.ts"
import { withRequest } from "../../model/secrets.ts"
import { undeclaredWritesOf, withWrite, writeGroupsOf } from "../../model/writes.ts"
import { IssueLines, type PaneProps } from "./shared.tsx"

/**
 * Writes: the functions that write the script may call without asking me, by what they do,
 * grouped by plugin, each a box to tick in `writes` of `script.json`. Above them, what approving
 * them means; a name it declares that this Daive does not offer as a write, with its issue and a
 * way to take it out; and the writes its code imports without declaring them, which will ask.
 */
export const WritesPane = (panes: PaneProps) => {
  const { draft, change } = panes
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
  // A request with a secret is not a plugin's: `SecretsPane` shows it.
  const strays = declared.filter((id) => !offered.has(id) && !looksLikeSecretWrite(id))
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
      {secretsOf(draft.file).length === 0 && !declared.some(looksLikeSecretWrite) ? null : (
        <SecretRequests {...panes} />
      )}
    </div>
  )
}

/** The requests with a secret it may make without asking me, each a method and an address. */
const SecretRequests = ({ draft, change, errorAt }: PaneProps) => {
  const t = useT(ScriptMessages)
  const [text, setText] = useState("")
  const [wrong, setWrong] = useState(false)
  const requests = writesOf(draft.file).filter(looksLikeSecretWrite)
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="font-medium text-primary text-small">{t("secrets.requests")}</h3>
      {requests.length === 0 ? (
        <p className="text-small text-secondary">{t("secrets.requestsNone")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {requests.map((write) => {
            const error = errorAt(`writes.${(draft.file.writes ?? []).indexOf(write)}`)
            return (
              <li key={write} className="flex items-start gap-2.5">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-small">
                  <code className="font-mono text-mono-sm break-all text-primary">{write}</code>
                  {error === undefined ? null : <span className="text-danger">{error}</span>}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={X}
                  aria-label={t("secrets.takeOut", { name: write })}
                  onClick={() =>
                    change((current) => ({
                      ...current,
                      file: withWrite(current.file, write, false),
                    }))
                  }
                >
                  {t("writes.takeOut")}
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (withRequest(draft.file, text) === null) return setWrong(true)
          change((current) => ({
            ...current,
            file: withRequest(current.file, text) ?? current.file,
          }))
          setText("")
        }}
      >
        <Field
          label={t("secrets.requestAdd")}
          help={t("secrets.requestsHelp")}
          error={wrong ? t("issue.writeCall", { write: text }) : undefined}
        >
          {(ids) => (
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  value={text}
                  onChange={(event) => {
                    setText(event.target.value)
                    setWrong(false)
                  }}
                  placeholder="POST https://api.acme.com/deploys"
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <Button type="submit" icon={Plus}>
                {t("secrets.declareButton")}
              </Button>
            </div>
          )}
        </Field>
      </form>
    </section>
  )
}
