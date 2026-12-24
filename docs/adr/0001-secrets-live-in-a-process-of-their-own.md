# Secrets live in a process of their own

Neither Claude nor a script may ever obtain a secret, even by looking for it. A plugin's code runs in Daive's server and is reloaded as soon as its file changes, so a session that edits a plugin would run its code beside the secrets. We therefore keep them in the keeper, a small process the `daive` command starts: it holds the vault, unlocked by my passphrase once per launch, and makes the requests that need a secret. The server, the plugins, the scripts and Claude name a secret and never receive it.

## Considered options

- **The system keychain holds the key.** Any program of my account asks it for the key exactly as Daive would, in silence.
- **Lock again whenever code changes.** Simple, but writing a plugin with real secrets would ask for the passphrase at every save.
- **Another system user.** The only real wall against a program written to attack Daive, at the price of `sudo` and a service to maintain.

## Consequences

- `PluginSettings.secret` gives a handle, not a value: a break for a plugin written against 0.1.
- The keeper serves a page of its own, with no plugin code in it. Whatever widens an access is done there and asks for the passphrase again.
- One exception, before there is a vault: `daive new` asks in the terminal for the passphrase, the first bridges and the first secrets. It hands them over a pipe to a keeper of the installation (`keeper/setup.ts`), which only ever makes a new vault, answers no value and serves nothing. The process that reads what the plugins ask, and so loads their code, is another one.
- The code of a bridge runs in the keeper. It is loaded only as I last accepted it.
- What a service answers comes back to the server. Slack's answer to a request made with my token holds the address of a live connection, with a ticket that opens it and lasts a short time: the server sees that ticket, never the token. We accept it, since the server receives the messages anyway; the address goes in no trace, log or error.
- Not covered: a debugger attached to the keeper, and Daive's own files changed on disk before I type my passphrase.
