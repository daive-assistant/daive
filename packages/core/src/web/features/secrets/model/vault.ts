import { MY_SECRETS, type VaultSecret, type VaultState } from "@daive/sdk/contracts"

/** What the band over the pages says, or `null` when the vault wants nothing of me. */
export const bandOf = (vault: VaultState): "locked" | "plain" | null =>
  vault.lock === "locked" ? "locked" : vault.plain ? "plain" : null

/** The secrets by owner: mine first, then each plugin's, by its name. */
export const byOwner = (
  secrets: ReadonlyArray<VaultSecret>,
  nameOf: (plugin: string) => string,
): ReadonlyArray<readonly [string, ReadonlyArray<VaultSecret>]> => {
  const owners = new Map<string, Array<VaultSecret>>()
  for (const secret of secrets) {
    const held = owners.get(secret.owner)
    if (held === undefined) owners.set(secret.owner, [secret])
    else held.push(secret)
  }
  const rank = (owner: string) => (owner === MY_SECRETS ? "" : nameOf(owner))
  return [...owners].toSorted(([a], [b]) => rank(a).localeCompare(rank(b)))
}
