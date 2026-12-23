# Using a secret

A script uses a token of mine without ever having it: it names the secret, and Daive's vault makes the request with the value in its place.

```ts
import { secrets } from "daive:core"

export default async function () {
  const answer = await secrets.fetch("https://api.acme.com/deploys", {
    headers: { Authorization: "Bearer {{ACME_TOKEN}}" },
  })
  if (!answer.ok) throw new Error(`Acme answered ${answer.status}`)
  return { deploys: await answer.json() }
}
```

`secrets.fetch` takes what `fetch` takes and gives a `Response`. The name goes in a header, never in the address nor in the body. Basic authentication is written in clear, `Basic me:{{ACME_TOKEN}}`: the vault encodes it. A value the service sends back as it is reads `•••`.

## script.json

```json
{
  "secrets": ["ACME_TOKEN"],
  "writes": ["POST https://api.acme.com/deploys"]
}
```

- `secrets`: the names of the secrets it uses. Never a value: the file is in git, and a colleague's vault holds their own value under the same name.
- `writes` takes, beside the functions of the plugins, the requests with a secret that may leave without asking me: a method and an address without a query. One part of the path may be `*`: `POST https://api.acme.com/projects/*/deploys`.

The **Secrets** tab of the editor sets both, shows the names my vault holds and where each may go, and opens the vault on one it lacks.

## What asks me

Saving or launching the script does not approve its secrets: I do that on the vault's page, with my passphrase. The **Secrets** tab asks for it, and so does its first run.

| | A read (`GET`, `HEAD`) | A write it declares | Any other write |
|---|---|---|---|
| The vault approved the script as it is | leaves | leaves | asks |
| It did not, or a file of its folder changed since | asks | asks | asks |
| A test | as above | asks | asks |
| A dry run | as above | held | held |

A read that asks does so once per run. A secret marked **Ask me at every use** always asks. The card shows the request as the script wrote it, with `{{ACME_TOKEN}}`. A run nobody watches waits for my answer. Each write leaves a line in the run's log.

## When nothing leaves

The call rejects, and says why, when the vault is locked, when it holds no such secret, when I did not accept the address for it, or when I say no. A refusal of the service itself is a `Response`, as with `fetch`. A held write resolves an empty 204.

The code of a workflow's step uses no secret: it calls a script that does.
