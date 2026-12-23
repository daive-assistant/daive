# Vault

Daive's vault holds my secrets and makes the requests that need them. This plugin adds **bridges** to it: a secret then stays where I already keep it, and the vault reads it from there.

One type of bridge for now: **Infisical**. I may add several, one per project or per server.

## Add a bridge to Infisical

1. In Infisical, I make a **machine identity** with **Universal Auth**, and give it a role that only reads the secrets of one project.
2. In Daive, **Bridges › Add a bridge** opens the vault's own page, where I fill in:

| Field | What it is |
|---|---|
| Address | `https://app.infisical.com`, `https://eu.infisical.com`, or my own server's. `https` only, but on this machine. |
| Project ID | In the project's settings. |
| Client ID, Client secret | The machine identity's. The client secret stays in the vault, encrypted with my passphrase. |

3. **Test** says whether the identity opens Infisical. It reads no secret: a wrong project shows at the first one.

## Name a secret

On the vault's page, a secret comes from what I type there or from a bridge. From Infisical, it is named by its environment, its folder and its name: `dev/daive/GITLAB_TOKEN`, or `dev/GITLAB_TOKEN` at the root. This holds for the secrets of the plugins (GitLab's token) as for mine.

The **Bridges** page shows each bridge, when it last answered, and the secrets that come from it, by name.

## When it reads

- When a request needs the secret, then again after an hour.
- At once when a service answers that the token is refused: a token I changed in Infisical works from the next request.
- Out of reach, Infisical's last value still serves. A secret removed, or an access taken back, is forgotten at the next read.
- An identity Infisical refused is not tried again until I press **Test**: Infisical locks one refused several times in a row.

A value stays in the memory of the vault's process. It is never written on this machine, and the plugin only reads: it changes nothing in Infisical.

## Try it

`pnpm sandbox:vault` runs a project with this plugin on a fake Infisical, which holds the token of a made-up service.

- `/conversation uses-a-secret` in a session: Claude reads with the token, then asks me before it writes.
- `daive happen vault/rotate`: the token changes in Infisical, and the next request follows.
- `daive happen vault/revoke` and `daive happen vault/restore`: Infisical refuses the identity, then accepts it again.
