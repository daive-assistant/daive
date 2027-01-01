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

### Plugins

**Contract**:
What Daive agrees to call one kind of thing of my work, whatever tool it comes from: what an issue is, what happens to it, what may be done with it.
_Avoid_: Interface, port, schema (the shape of a value, which a contract uses)

**Domain plugin**:
A plugin that holds a contract and the pages that show it: Issues, Merge Requests, Knowledge. It knows no tool by name.
_Avoid_: Feature, module

**Connector**:
What feeds one or more contracts from one outside tool, and carries back what is done there: GitLab, GitHub, Linear, Notion. It brings the connection only, never an agent nor a workflow.
_Avoid_: Integration, adapter, plugin (when the tool is meant)

**Tool plugin**:
A plugin without a contract, which gives Claude or me something to work with: a browser, an editor.

**Extra**:
What one tool knows of a thing and its contract does not say, such as the cycle of a Linear issue. Shown and usable, and whatever uses it is tied to that tool.
_Avoid_: Custom field, metadata

**Issue**:
Something to do or to solve. It may come from Linear, GitHub or Sentry, or be a note of mine that no tool holds.
_Avoid_: Ticket, task, card

**Merge request**:
A change proposed to a repository, to be reviewed then merged, whatever its forge calls it.
_Avoid_: Pull request (outside of what GitHub itself says), PR, MR

**Knowledge**:
The documents, notes and memories I and Claude go back to, whatever tool holds them.
_Avoid_: Graph, wiki, docs

### Work that lasts

**Workflow**:
A path my work follows, mine and tied to the tools I use. It may be three steps long or last for weeks.
_Avoid_: Recipe, pipeline (what a forge runs), factory

**Phase**:
A part of a workflow that a status starts. Work may come back to an earlier phase as often as it must.
_Avoid_: Stage (where a thing stands in its own life), step (one thing a phase does)

**Rescue agent**:
The agent called when a workflow no longer knows what to do. It unblocks the case at hand, then offers me a better workflow; it never changes one by itself.
_Avoid_: Orchestrator

**Setup**:
Everything I wrote and connected in my Daive. A "software factory" is a setup, never a thing Daive knows.
_Avoid_: Factory, template
