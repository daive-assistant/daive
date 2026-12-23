# Daive

A local web app around Claude Code. This glossary holds the words whose meaning was settled; it says what they are, never how they are built.

## Language

### Secrets

**Secret**:
A value that neither Claude nor a script may ever obtain, even by looking for it. It is known to them by its name only.
_Avoid_: Variable (a constant of the project, shared and readable), custom env var, credential

**Vault**:
What Daive itself keeps of my secrets, unreadable while it is locked.
_Avoid_: Secret store, keychain

**Locked / Unlocked**:
The two states of the vault. It is unlocked by a gesture of mine, once per launch of Daive; while it is locked, whatever needs a secret waits.
_Avoid_: Closed, open, encrypted

**Passphrase**:
The words I type to unlock the vault. Nothing recovers it once forgotten.
_Avoid_: Password, master key

**Bridge**:
A link to an outside place where some of my secrets live, from which Daive reads them.
_Avoid_: Secret provider, backend, store

**Destination**:
An exact origin a secret may be sent to. Every secret has its own, a plugin's included, and I alone accept a new one.
_Avoid_: Address (where a secret lives in a bridge), allowed host, scope

**Brokered call**:
A request made on behalf of a plugin, a script or Claude, which names the secret and never receives it.
_Avoid_: Proxy, secret fetch
