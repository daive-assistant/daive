import { MY_SECRET_NAME_PATTERN, MY_SECRETS, type VaultSecret } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Banner, Button, Checkbox, Field, Input } from "@daive/sdk/ui"
import { requestSecretUseAtom, useVault, VaultButton } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { KeyRound, Plus, ShieldCheck, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { ScriptMessages } from "../../../messages.ts"
import { type ScriptFile, secretsOf, secretUseOf } from "../../../shared/script.ts"
import { approvalOf, withSecret } from "../../model/secrets.ts"
import { PaneHeading, type PaneProps } from "./shared.tsx"

/** The saved script the vault approves: its name and its folder's digest. */
export interface SavedScript {
  readonly name: string
  readonly file: ScriptFile
  readonly digest: string
}

/**
 * Secrets: which secrets of my vault the script's requests may name, each a box to tick in
 * `secrets` of `script.json`; a name my vault does not hold, with a way to add it there; and
 * whether my vault approved the script as it is saved. No value is ever here.
 */
export const SecretsPane = ({
  draft,
  change,
  errorAt,
  saved,
}: PaneProps & {
  /** `null`: it is new, or changed since its last save. */
  readonly saved: SavedScript | null
}) => {
  const t = useT(ScriptMessages)
  const vault = useVault()
  const open = vault.lock === "open"
  const mine = vault.secrets.filter((one) => one.owner === MY_SECRETS)
  const declared = secretsOf(draft.file)
  const missing = declared.filter((name) => !mine.some((one) => one.name === name))
  const set = (name: string, on: boolean) =>
    change((current) => ({ ...current, file: withSecret(current.file, name, on) }))

  return (
    <div className="flex flex-col gap-5">
      <Banner tone="info" icon={KeyRound}>
        {t("secrets.how")}
      </Banner>
      <section className="flex flex-col gap-2.5">
        <PaneHeading
          actions={
            <VaultButton size="sm" variant="ghost">
              {t("secrets.open")}
            </VaultButton>
          }
        >
          {t("secrets.mine")}
        </PaneHeading>
        {mine.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {mine.map((secret) => (
              <li key={secret.name}>
                <Checkbox
                  checked={declared.includes(secret.name)}
                  onChange={(on) => set(secret.name, on)}
                  label={<code className="font-mono text-mono-sm">{secret.name}</code>}
                  description={<Places secret={secret} />}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-small text-secondary">
            {open ? t("secrets.none") : t("secrets.closed")}
          </p>
        )}
        {missing.length === 0 ? null : (
          <ul className="flex flex-col gap-2">
            {missing.map((name) => (
              <li key={name} className="flex flex-wrap items-center gap-2.5">
                <TriangleAlert aria-hidden className="size-4 shrink-0 text-warning" />
                <span className="flex min-w-0 flex-1 flex-col text-small">
                  <code className="font-mono text-mono-sm break-all text-primary">{name}</code>
                  <span className="text-secondary">
                    {errorAt(`secrets.${(draft.file.secrets ?? []).indexOf(name)}`) ??
                      (open ? t("secrets.missing") : t("secrets.unread"))}
                  </span>
                </span>
                {open && MY_SECRET_NAME_PATTERN.test(name) ? (
                  <VaultButton size="sm" about={{ owner: MY_SECRETS, name }}>
                    {t("secrets.add")}
                  </VaultButton>
                ) : null}
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t("secrets.takeOut", { name })}
                  onClick={() => set(name, false)}
                >
                  {t("writes.takeOut")}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <DeclareSecret onDeclare={(name) => set(name, true)} />
      </section>
      {declared.length === 0 ? null : <VaultApproval saved={saved} />}
    </div>
  )
}

const Places = ({ secret }: { readonly secret: VaultSecret }) => {
  const t = useT(ScriptMessages)
  const places =
    secret.destinations.length === 0
      ? t("secrets.goesNowhere")
      : t("secrets.goesTo", { places: secret.destinations.join(", ") })
  return <>{secret.ask ? `${places} · ${t("secrets.asks")}` : places}</>
}

const DeclareSecret = ({ onDeclare }: { readonly onDeclare: (name: string) => void }) => {
  const t = useT(ScriptMessages)
  const [name, setName] = useState("")
  const wrong = name !== "" && !MY_SECRET_NAME_PATTERN.test(name)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (name === "" || wrong) return
        onDeclare(name)
        setName("")
      }}
    >
      <Field
        label={t("secrets.declare")}
        help={t("secrets.declareHelp")}
        error={wrong ? t("issue.secretName", { name }) : undefined}
      >
        {(ids) => (
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                invalid={ids.invalid}
                value={name}
                onChange={(event) => setName(event.target.value.trim())}
                placeholder="ACME_TOKEN"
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
  )
}

/** Whether my vault approved the script as it is saved, and the way to have it do so. */
const VaultApproval = ({ saved }: { readonly saved: SavedScript | null }) => {
  const t = useT(ScriptMessages)
  const vault = useVault()
  const request = useAtomSet(requestSecretUseAtom)
  const use = saved === null ? null : secretUseOf(saved.name, saved.file, saved.digest)
  const state = use === null ? "unsaved" : approvalOf(vault, use)
  return (
    <section className="flex flex-col gap-2.5">
      <PaneHeading>{t("secrets.approval")}</PaneHeading>
      <p className="flex items-start gap-1.5 text-small text-secondary">
        {state === "approved" ? (
          <ShieldCheck aria-hidden className="mt-0.5 size-3.5 shrink-0 text-success" />
        ) : (
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
        )}
        {state === "closed" ? t("secrets.closed") : t(`secrets.${state}`)}
      </p>
      {state === "asked" ? (
        <VaultButton size="sm" variant="primary">
          {t("secrets.approve")}
        </VaultButton>
      ) : state === "notApproved" && use !== null ? (
        <Button size="sm" onClick={() => request({ payload: use })}>
          {t("secrets.ask")}
        </Button>
      ) : null}
    </section>
  )
}
