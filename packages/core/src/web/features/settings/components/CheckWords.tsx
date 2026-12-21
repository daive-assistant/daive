import type { CheckKind, Preferences } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button, Checkbox, FormActionBar, IconButton, Input } from "@daive/sdk/ui"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { Plus, X } from "lucide-react"
import { useEffect, useState } from "react"
import { setPreferencesAtom } from "../data/preferences.ts"
import { SettingsWebMessages } from "../messages.ts"
import {
  CHECK_KINDS,
  CHECK_PREFIX_AT_MOST,
  type CheckWord,
  checkWordsOf,
  sameCheckWords,
  toggledKind,
} from "../model/checkWords.ts"
import { sessionsPatch } from "../model/sessionDefaults.ts"

const KIND_WORDS = {
  test: "checkKindTest",
  typecheck: "checkKindTypecheck",
  lint: "checkKindLint",
  build: "checkKindBuild",
} as const satisfies Readonly<Record<CheckKind, string>>

/**
 * My own checks: commands the receipt under Claude's answer counts as a test, a type check, a lint
 * or a build, beyond the vocabulary and the scripts of the project. Saved with the bar under the
 * list; a receipt already on screen reads them again as soon as they are saved.
 */
export const CheckWords = ({ preferences }: { readonly preferences: Preferences }) => {
  const t = useT(SettingsWebMessages)
  const save = useAtomSet(setPreferencesAtom, { mode: "promiseExit" })
  const saved = preferences.sessions.checks
  const [typed, setTyped] = useState<ReadonlyArray<CheckWord>>(saved)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  // Saved elsewhere (another tab): the rows follow while I have not changed them.
  const [base, setBase] = useState<ReadonlyArray<CheckWord>>(saved)
  useEffect(() => {
    if (sameCheckWords(saved, base)) return
    if (sameCheckWords(typed, base)) setTyped(saved)
    setBase(saved)
  }, [saved, base, typed])
  const words = checkWordsOf(typed)
  const dirty = words === null || !sameCheckWords(words, saved)
  const change = (index: number, next: CheckWord) =>
    setTyped(typed.map((row, at) => (at === index ? next : row)))
  const submit = async () => {
    if (words === null) return
    setPending(true)
    const exit = await save({ payload: { patch: sessionsPatch(preferences, { checks: words }) } })
    setPending(false)
    setFailed(Exit.isFailure(exit))
    if (Exit.isSuccess(exit)) setTyped(words)
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="flex flex-col gap-4 rounded-xl border border-default bg-raised p-4 shadow-xs">
        {typed.length === 0 ? <p className="text-small text-tertiary">{t("checksNone")}</p> : null}
        {typed.map((row, index) => (
          // A row has no identity of its own: its place in the list is its key.
          <div key={index} className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <Input
                aria-label={t("checkCommandAt", { position: index + 1 })}
                value={row.prefix}
                maxLength={CHECK_PREFIX_AT_MOST}
                placeholder="./ci.sh"
                className="flex-1 font-mono"
                spellCheck={false}
                onChange={(event) => change(index, { ...row, prefix: event.target.value })}
              />
              <IconButton
                icon={X}
                variant="ghost"
                label={t("checkRemove", { command: row.prefix.trim() })}
                onClick={() => setTyped(typed.filter((_, at) => at !== index))}
              />
            </div>
            <fieldset className="flex flex-wrap gap-x-4 gap-y-1 border-0 p-0">
              <legend className="sr-only">{t("checkKindsLabel")}</legend>
              {CHECK_KINDS.map((kind) => (
                <Checkbox
                  key={kind}
                  label={t(KIND_WORDS[kind])}
                  checked={row.checks.includes(kind)}
                  onChange={(on) =>
                    change(index, { ...row, checks: toggledKind(row.checks, kind, on) })
                  }
                />
              ))}
            </fieldset>
          </div>
        ))}
        <div>
          <Button
            size="sm"
            variant="secondary"
            icon={Plus}
            onClick={() => setTyped([...typed, { prefix: "", checks: [] }])}
          >
            {t("checkAdd")}
          </Button>
        </div>
      </div>
      <FormActionBar
        width="full"
        dirty={dirty}
        pending={pending}
        onSave={() => void submit()}
        onDiscard={() => {
          setTyped(saved)
          setFailed(false)
        }}
        disabledReason={words === null ? t("checksIncomplete") : undefined}
        error={failed ? t("preferenceFailed") : undefined}
      />
    </form>
  )
}
