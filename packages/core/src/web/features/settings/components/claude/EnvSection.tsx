import { isSecretEnvName, type Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Badge, Button, FormActionBar, IconButton, Input, SecretField } from "@daive/sdk/ui"
import { Lock, Plus, X } from "lucide-react"
import { useMemo, useState } from "react"
import {
  type EnvRow,
  envChange,
  envDirty,
  envProblemOf,
  envRowsOf,
  visibleRowsOf,
} from "../../model/claudeSettings.ts"
import { ClaudeWebMessages } from "./messages.ts"
import { type Saved, useClaudeSave, useDraft } from "./useClaudeSave.ts"

const sameRows = (a: ReadonlyArray<EnvRow>, b: ReadonlyArray<EnvRow>) => !envDirty(a, b)

/** A hidden variable: set, never shown; replaced or removed at once. */
const HiddenVariable = ({ saved, name }: { readonly saved: Saved; readonly name: string }) => {
  const t = useT(ClaudeWebMessages)
  const save = useClaudeSave(saved)
  const fail = (failure: Text | null) => {
    if (failure !== null) throw failure
  }
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="flex w-64 shrink-0 items-center gap-2">
        <Lock aria-hidden className="size-3.5 shrink-0 text-tertiary" />
        <span className="truncate font-mono text-mono-sm text-primary" title={name}>
          {name}
        </span>
        <Badge tone="neutral" variant="soft">
          {t("envHidden")}
        </Badge>
      </div>
      <SecretField
        aria-label={name}
        className="min-w-0 flex-1"
        status={{ set: true, hint: null, updatedAt: null }}
        placeholder={t("secretPlaceholder")}
        clearTitle={t("secretClearTitle", { name })}
        clearBody={t("secretClearBody")}
        onSave={async (value) => fail(await save({ _tag: "Patch", patch: {} }, { [name]: value }))}
        onClear={async () => fail(await save({ _tag: "Patch", patch: {} }, { [name]: null }))}
        describeError={(cause) =>
          typeof cause === "object" && cause !== null && ("key" in cause || "literal" in cause) ? (
            <TextView text={cause as Text} />
          ) : (
            t("saveFailed")
          )
        }
      />
    </li>
  )
}

/** The variables of `env`: the hidden ones first, then the visible ones edited as rows. */
export const EnvSection = ({ saved }: { readonly saved: Saved }) => {
  const t = useT(ClaudeWebMessages)
  const save = useClaudeSave(saved)
  const savedRows = useMemo(() => envRowsOf(saved.document), [saved.document])
  const [rows, setRows] = useDraft(savedRows, sameRows)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<Text | null>(null)
  const dirty = envDirty(rows, savedRows)
  const problem = dirty ? envProblemOf(rows, saved.hidden) : null
  const problemText =
    problem === null
      ? undefined
      : problem._tag === "badName"
        ? t("envBadName", { name: problem.name })
        : t("envTwice", { name: problem.name })
  const submit = async () => {
    if (problem !== null) return
    const { patch, secrets } = envChange(rows)
    setPending(true)
    const failed = await save({ _tag: "Patch", patch }, secrets)
    setPending(false)
    setFailure(failed)
    // Saved: the rows become what the file now shows, a secret gone to its hidden row.
    if (failed === null) setRows(visibleRowsOf(rows))
  }
  const edit = (at: number, change: Partial<EnvRow>) =>
    setRows(rows.map((row, index) => (index === at ? { ...row, ...change } : row)))
  const empty = rows.length === 0 && saved.hidden.length === 0
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="overflow-hidden rounded-xl border border-default bg-raised shadow-xs">
        {empty ? null : (
          <div className="flex gap-3 border-b border-subtle bg-sunken/40 px-4 py-2 text-caption font-medium text-tertiary uppercase">
            <span className="w-64 shrink-0">{t("envName")}</span>
            <span>{t("envValue")}</span>
          </div>
        )}
        <ul className="divide-y divide-subtle">
          {saved.hidden.map((name) => (
            <HiddenVariable key={name} saved={saved} name={name} />
          ))}
          {rows.map((row, at) => (
            <li key={at} className="flex flex-col gap-1 px-4 py-2.5">
              <div className="flex items-center gap-3">
                {/* The field's frame is `w-full`: its width is its box's. */}
                <div className="w-64 shrink-0">
                  <Input
                    aria-label={t("envName")}
                    className="font-mono"
                    placeholder="MY_VARIABLE"
                    value={row.name}
                    onChange={(event) => edit(at, { name: event.target.value })}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <Input
                    aria-label={t("envValue")}
                    className="font-mono"
                    placeholder={t("envValue")}
                    value={row.value}
                    type={isSecretEnvName(row.name) ? "password" : "text"}
                    leading={isSecretEnvName(row.name) ? <Lock className="size-3.5" /> : undefined}
                    onChange={(event) => edit(at, { value: event.target.value })}
                  />
                </div>
                <IconButton
                  icon={X}
                  size="sm"
                  label={t("envRemove", { name: row.name })}
                  onClick={() => setRows(rows.filter((_, index) => index !== at))}
                />
              </div>
              {isSecretEnvName(row.name) ? (
                <p className="pl-1 text-small text-tertiary">{t("envSecretNote")}</p>
              ) : null}
            </li>
          ))}
        </ul>
        {empty ? (
          <p className="px-4 py-6 text-center text-small text-tertiary">{t("envEmpty")}</p>
        ) : null}
        <div className="border-t border-subtle px-3 py-2">
          <Button
            variant="ghost"
            size="sm"
            icon={Plus}
            onClick={() => setRows([...rows, { name: "", value: "" }])}
          >
            {t("envAdd")}
          </Button>
        </div>
      </div>
      <FormActionBar
        width="full"
        dirty={dirty}
        pending={pending}
        onSave={() => void submit()}
        onDiscard={() => {
          setRows(savedRows)
          setFailure(null)
        }}
        disabledReason={problemText}
        error={failure === null ? undefined : <TextView text={failure} />}
      />
    </form>
  )
}
