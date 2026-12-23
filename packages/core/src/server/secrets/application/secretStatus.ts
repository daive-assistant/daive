import type { SecretStatus, VaultState } from "@daive/sdk/contracts"

/** The status of the secret `name` of `owner`, as the vault says it now. */
export const secretStatusOf = (state: VaultState, owner: string, name: string): SecretStatus => {
  // Before a passphrase is chosen there is no vault: no secret is set.
  if (state.lock === "locked" || state.lock === "absent") {
    return { state: "closed", updatedAt: null, waiting: null, problem: null }
  }
  const secret = state.secrets.find((one) => one.owner === owner && one.name === name)
  if (secret === undefined) return { state: "unset", updatedAt: null, waiting: null, problem: null }
  return {
    state: "set",
    updatedAt: secret.updatedAt,
    waiting: state.pending.find((one) => one.owner === owner && one.name === name)?.origin ?? null,
    problem: secret.problem,
  }
}

/**
 * What changes when a request of `owner` that names a secret may go otherwise than before: the
 * lock, a value, an address accepted.
 */
export const secretsStampOf = (state: VaultState, owner: string): string =>
  JSON.stringify([
    state.lock,
    state.secrets
      .filter((one) => one.owner === owner)
      .map(({ name, updatedAt, destinations }) => [name, updatedAt, destinations]),
  ])
