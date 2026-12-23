import { type SecretUse, secretWriteOf, type VaultState } from "@daive/sdk/contracts"
import { type ScriptFile, secretsOf } from "../../shared/script.ts"
import { withWrite } from "./writes.ts"

/** The secrets a script declares, as its editor chooses them and reads its approval. Pure. */

/** `file` declaring the secret `name` (`on`), or no longer: the key goes with the last one. */
export const withSecret = (file: ScriptFile, name: string, on: boolean): ScriptFile => {
  const others = secretsOf(file).filter((one) => one !== name)
  const next = on ? [...others, name] : others
  const { secrets: _, ...rest } = file
  return next.length === 0 ? rest : { ...rest, secrets: next }
}

/** `file` declaring the request `text`, its spaces put in order; `null`: it is not one. */
export const withRequest = (file: ScriptFile, text: string): ScriptFile | null => {
  const read = secretWriteOf(text)
  return read === null ? null : withWrite(file, `${read.method} ${read.address}`, true)
}

const same = (a: SecretUse, b: SecretUse): boolean => a.user === b.user && a.digest === b.digest

/** What my vault says of a script as it is saved. */
export const approvalOf = (
  vault: Pick<VaultState, "lock" | "uses" | "asked">,
  use: SecretUse,
): "closed" | "approved" | "asked" | "notApproved" =>
  vault.lock !== "open"
    ? "closed"
    : vault.uses.some((one) => same(one, use))
      ? "approved"
      : vault.asked.some((one) => same(one, use))
        ? "asked"
        : "notApproved"
