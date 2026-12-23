import type { BridgeType } from "./bridge.ts"
import { Html, html } from "./html.ts"
import {
  type BridgeProblem,
  type CodeChange,
  type KeeperState,
  MINE,
  type SecretState,
} from "./protocol.ts"

/**
 * The keeper's page: plain forms, no script at all, and nothing a plugin wrote. Whatever widens an
 * access is a form here, with the passphrase in it.
 */

/** What the address of the page asks to have filled in (`/?owner=gitlab&name=token&to=…`). */
export interface Prefill {
  readonly owner: string
  readonly name: string
  readonly to: string
}

export interface PageInput {
  readonly state: KeeperState
  readonly broken: string | null
  readonly types: ReadonlyMap<string, BridgeType>
  readonly theatre: boolean
  readonly prefill: Prefill
  readonly said: { readonly text: string; readonly wrong: boolean } | null
}

const PROBLEMS: Readonly<Record<BridgeProblem, string>> = {
  missing: "The bridge finds no such secret.",
  refused: "The bridge refused your credentials.",
  unreachable: "The bridge does not answer.",
  unusable: "What the bridge gave cannot be used: too short, or not one line of text.",
  "unknown-type": "The project no longer lists the plugin this bridge comes from.",
}

const CHANGES: Readonly<Record<CodeChange["change"], string>> = {
  added: "new",
  changed: "changed",
  removed: "removed",
}

const phraseField = (theatre: boolean, autofocus = false): Html =>
  theatre
    ? html``
    : html`<label>Passphrase <input type="password" name="phrase" required autocomplete="current-password"${autofocus ? html` autofocus` : null}></label>`

const newPhraseFields = (theatre: boolean): Html =>
  theatre
    ? html``
    : html`<label>New passphrase <input type="password" name="next" required minlength="12" autocomplete="new-password"></label>
<label>The same again <input type="password" name="again" required minlength="12" autocomplete="new-password"></label>`

const ownerOf = (owner: string): string => (owner === MINE ? "Mine" : owner)

const hidden = (name: string, value: string): Html =>
  html`<input type="hidden" name="${name}" value="${value}">`

const plainNotice = ({ state, theatre }: PageInput): Html | null =>
  !state.plain || state.lock === "locked"
    ? null
    : html`<section class="warn"><h2>Secrets are still written in clear</h2>
<p>An earlier Daive kept them in <code>secrets.json</code>, where any program you run could read them. Once they are in the vault, replace each of them where it was made: a copy may exist.</p>
${
  state.lock === "open" &&
  html`<form method="post" action="/plain/take">${phraseField(theatre)}<button>Put them in the vault</button></form>`
}
<form method="post" action="/plain/drop"><button class="quiet">Delete them</button></form></section>`

const codeNotice = (changes: ReadonlyArray<CodeChange>): Html | null =>
  changes.length === 0
    ? null
    : html`<div class="warn"><p><strong>The code that will hold your secrets is not the one you last unlocked.</strong> Expected after an update of Daive or of a plugin. If you did neither, do not type your passphrase: look at these files first.</p>
<details><summary>${changes.length} ${changes.length === 1 ? "file" : "files"}</summary><ul>${changes.map((one) => html`<li><code>${one.file}</code> ${CHANGES[one.change]}</li>`)}</ul></details></div>`

const newVault = (input: PageInput): Html => html`<section><h2>Choose a passphrase</h2>
<p>It opens your vault, once each time you start Daive. Neither Claude nor a script can read what is inside. Nobody can give it back to you: forgotten, the secrets are lost and you enter them again.</p>
${input.state.plain && html`<p>The secrets Daive kept in clear go into the vault, and their file is deleted. Each will ask you where it may be sent.</p>`}
<form method="post" action="/create">${newPhraseFields(input.theatre)}<button>Create the vault</button></form></section>`

const locked = (input: PageInput): Html => html`<section><h2>The vault is locked</h2>
${codeNotice(input.state.codeChanges)}
<form method="post" action="/unlock">${hidden("seen", JSON.stringify(input.state.codeChanges))}${phraseField(input.theatre, true)}<button>Unlock</button></form></section>`

const waiting = ({ state, theatre }: PageInput): Html | null =>
  state.pending.length + state.asked.length === 0
    ? null
    : html`<section class="warn"><h2>Waiting for you</h2>
${state.pending.map(
  (
    one,
  ) => html`<article><p><strong>${ownerOf(one.owner)}</strong> asks to send <code>${one.name}</code> to <code class="origin">${one.origin}</code></p>
<p class="help">Accept it only if this is the service the secret comes from.</p>
<form method="post" action="/destinations/accept">${hidden("owner", one.owner)}${hidden("name", one.name)}${hidden("origin", one.origin)}${phraseField(theatre)}<button>Accept</button></form>
<form method="post" action="/destinations/refuse">${hidden("owner", one.owner)}${hidden("name", one.name)}${hidden("origin", one.origin)}<button class="quiet">Refuse</button></form></article>`,
)}
${state.asked.map(
  (
    one,
  ) => html`<article><p><strong>${one.user}</strong> asks to use ${one.secrets.map((name) => html`<code>${name}</code> `)}</p>
<p>It reads where these secrets may go without asking you. ${
    one.writes.length === 0
      ? "Each write asks you."
      : "These writes leave without asking you, any other asks:"
  }</p>
${one.writes.length > 0 && html`<ul>${one.writes.map((write) => html`<li><code>${write}</code></li>`)}</ul>`}
<p class="help">This is for its code as it is now (${one.digest.slice(0, 12)}): changed, it asks again.</p>
<form method="post" action="/uses/approve">${hidden("user", one.user)}${hidden("digest", one.digest)}${phraseField(theatre)}<button>Approve</button></form>
<form method="post" action="/uses/refuse">${hidden("user", one.user)}<button class="quiet">Refuse</button></form></article>`,
)}</section>`

const secretForm = (input: PageInput, secret: SecretState | null): Html => {
  const { state, prefill, theatre } = input
  const owner = secret?.owner ?? (prefill.owner === "" ? MINE : prefill.owner)
  const mine = owner === MINE
  const destinations = secret?.destinations.join("\n") ?? prefill.to
  return html`<form method="post" action="/secrets/set">${hidden("owner", owner)}
${
  secret === null
    ? html`<label>Name <input name="name" required value="${prefill.name}" placeholder="ACME_TOKEN" autocomplete="off" spellcheck="false"></label>`
    : hidden("name", secret.name)
}
${
  state.bridges.length > 0 &&
  html`<label>It comes from <select name="bridge"><option value="">what I type here</option>${state.bridges.map(
    (bridge) =>
      html`<option value="${bridge.id}"${secret?.from?.bridge === bridge.id ? html` selected` : null}>${bridge.label}</option>`,
  )}</select></label>
<label>Its name in the bridge <input name="reference" value="${secret?.from?.reference ?? ""}" autocomplete="off" spellcheck="false">${bridgeHelp(input)}</label>`
}
<label>Value <input type="password" name="value" autocomplete="off" spellcheck="false"${secret !== null && secret.from === null ? html` placeholder="unchanged"` : null}>${state.bridges.length > 0 && html`<span class="help">Left empty when it comes from a bridge.</span>`}</label>
<label>It may be sent to <textarea name="destinations" rows="2" spellcheck="false" placeholder="https://api.acme.com">${destinations}</textarea><span class="help">One address a line. It leaves for no other.</span></label>
${
  mine &&
  html`<label class="check"><input type="checkbox" name="claude" value="yes"${secret?.claude === true ? html` checked` : null}> Claude may use it in a session <span class="help">It reads without asking, and each write asks. It never sees the value.</span></label>
<label class="check"><input type="checkbox" name="ask" value="yes"${secret?.ask === true ? html` checked` : null}> Ask me at every use</label>`
}
${phraseField(theatre)}<button>${secret === null ? "Keep it" : "Save"}</button></form>`
}

const bridgeHelp = ({ types, state }: PageInput): Html => {
  const helps = [...new Set(state.bridges.map((one) => types.get(one.type)?.reference.help ?? ""))]
  return html`<span class="help">${helps.filter((one) => one !== "").join(" ")}</span>`
}

const secretItem = (input: PageInput, secret: SecretState): Html => {
  const bridge = input.state.bridges.find((one) => one.id === secret.from?.bridge)
  return html`<details><summary><code>${secret.name}</code> <span class="owner">${ownerOf(secret.owner)}</span>
<span class="help">${secret.destinations.length === 0 ? "goes nowhere yet" : secret.destinations.join(", ")}${bridge === undefined ? "" : ` · from ${bridge.label}`}${secret.claude ? " · Claude may use it" : ""}</span>
${secret.problem !== null && html`<span class="wrong">${PROBLEMS[secret.problem]}</span>`}</summary>
${secretForm(input, secret)}
<form method="post" action="/secrets/remove">${hidden("owner", secret.owner)}${hidden("name", secret.name)}${phraseField(input.theatre)}<button class="danger">Delete this secret</button></form></details>`
}

const secrets = (input: PageInput): Html => {
  const { state, prefill } = input
  const named = state.secrets.find(
    (one) => one.owner === (prefill.owner || MINE) && one.name === prefill.name,
  )
  const plugin = prefill.owner !== "" && prefill.owner !== MINE
  return html`<section><h2>Secrets</h2>
${state.secrets.length === 0 ? html`<p>The vault is empty.</p>` : html`${state.secrets.map((one) => secretItem(input, one))}`}
<h3>${named !== undefined ? `Change ${named.name}` : plugin ? `Add the secret ${prefill.owner} needs` : "Add a secret"}</h3>
${secretForm(input, named ?? null)}</section>`
}

const uses = ({ state, theatre }: PageInput): Html | null =>
  state.uses.length === 0
    ? null
    : html`<section><h2>What may use them</h2>${state.uses.map(
        (
          one,
        ) => html`<details><summary><strong>${one.user}</strong> <span class="help">${one.secrets.join(", ")}</span></summary>
${one.writes.length > 0 && html`<p>Without asking you:</p><ul>${one.writes.map((write) => html`<li><code>${write}</code></li>`)}</ul>`}
<form method="post" action="/uses/revoke">${hidden("user", one.user)}${phraseField(theatre)}<button class="danger">Take it back</button></form></details>`,
      )}</section>`

const bridges = ({ state, types, theatre }: PageInput): Html | null =>
  types.size + state.bridges.length === 0
    ? null
    : html`<section><h2>Bridges</h2><p>A bridge reads your secrets where you already keep them. What it gives is never written on this machine.</p>
${state.bridges.map(
  (
    one,
  ) => html`<details><summary><strong>${one.label}</strong> <span class="help">${types.get(one.type)?.label ?? one.type}</span>
${one.problem !== null && html`<span class="wrong">${PROBLEMS[one.problem]}</span>`}</summary>
<dl>${Object.entries(one.settings).map(([name, value]) => html`<dt>${types.get(one.type)?.fields.find((field) => field.name === name)?.label ?? name}</dt><dd>${value}</dd>`)}</dl>
<form method="post" action="/bridges/test">${hidden("id", one.id)}<button class="quiet">Test it</button></form>
<form method="post" action="/bridges/remove">${hidden("id", one.id)}${phraseField(theatre)}<button class="danger">Remove it</button></form></details>`,
)}
${[...types].map(
  ([
    id,
    type,
  ]) => html`<details><summary>Add ${type.label}</summary><form method="post" action="/bridges/add">${hidden("type", id)}
<label>What you call it <input name="label" value="${type.label}" autocomplete="off"></label>
${type.fields.map(
  (field) =>
    html`<label>${field.label} <input name="field.${field.name}"${field.secret === true ? html` type="password"` : null} value="${field.default ?? ""}" required autocomplete="off" spellcheck="false">${field.help !== undefined && html`<span class="help">${field.help}</span>`}</label>`,
)}
${phraseField(theatre)}<button>Add it</button></form></details>`,
)}</section>`

const phraseSection = ({ theatre }: PageInput): Html | null =>
  theatre
    ? null
    : html`<section><h2>Passphrase</h2><details><summary>Change it</summary><form method="post" action="/phrase">${phraseField(false)}${newPhraseFields(false)}<button>Change it</button></form></details></section>`

const STYLE = `
:root{color-scheme:light dark;--line:color-mix(in srgb,currentColor 18%,transparent);--dim:color-mix(in srgb,currentColor 65%,transparent)}
body{font:15px/1.5 system-ui,sans-serif;max-width:44rem;margin:0 auto;padding:2rem 1rem 4rem}
header{display:flex;align-items:center;gap:1rem}header h1{font-size:1.25rem;margin:0;flex:1}
section{border:1px solid var(--line);border-radius:.75rem;padding:1rem 1.25rem;margin:1rem 0}
h2{font-size:1.05rem;margin:0 0 .5rem}h3{font-size:.95rem;margin:1.25rem 0 .5rem}
label{display:block;margin:.6rem 0}label.check{display:flex;flex-wrap:wrap;gap:.4rem;align-items:center}
input:not([type=checkbox]),textarea,select{display:block;box-sizing:border-box;width:100%;font:inherit;padding:.45rem .6rem;border:1px solid var(--line);border-radius:.4rem;margin-top:.2rem}
button{font:inherit;padding:.4rem .9rem;border-radius:.4rem;border:1px solid var(--line);cursor:pointer;margin-top:.4rem;font-weight:600}
button.quiet{font-weight:400}button.danger{color:light-dark(#a11,#f88);font-weight:400}
details{border-top:1px solid var(--line);padding:.6rem 0}summary{cursor:pointer}
article{border-top:1px solid var(--line);padding:.6rem 0}article form{display:inline-block;margin-right:.5rem;vertical-align:bottom}
.help{color:var(--dim);font-size:.875rem;font-weight:400}.owner{font-size:.8rem;border:1px solid var(--line);border-radius:1rem;padding:0 .5rem}
.wrong{color:light-dark(#a11,#f88);display:block}.warn{border-left:4px solid light-dark(#b70,#fb5)}div.warn{padding-left:.8rem;margin:.8rem 0}
.said{border:1px solid var(--line);border-radius:.5rem;padding:.6rem .9rem;margin:1rem 0}
code{font-size:.9em;overflow-wrap:anywhere}dt{color:var(--dim);font-size:.875rem}dd{margin:0 0 .4rem}`

const body = (input: PageInput): Html => {
  if (input.broken !== null) {
    return html`<section class="warn"><h2>The vault cannot be read</h2><p>${input.broken}</p><p>Daive never writes over it. Put back a copy you have, or move the file away to start a new vault.</p></section>`
  }
  switch (input.state.lock) {
    case "new":
      return html`${plainNotice(input)}${newVault(input)}`
    case "locked":
      return locked(input)
    case "open":
      return html`${waiting(input)}${plainNotice(input)}${secrets(input)}${uses(input)}${bridges(input)}${phraseSection(input)}`
  }
}

/** The whole document; `nonce` is the one its style is allowed by. */
export const pageOf = (input: PageInput, nonce: string): string =>
  html`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Daive · Vault</title><style nonce="${nonce}">${new Html(STYLE)}</style></head><body>
<header><h1>Vault</h1>${input.state.lock === "open" && html`<form method="post" action="/lock"><button>Lock</button></form>`}</header>
${input.theatre && html`<p class="help">This is a sandbox: its secrets are fakes, so it asks for no passphrase.</p>`}
${input.said !== null && html`<p class="said${input.said.wrong ? " wrong" : ""}" role="${input.said.wrong ? "alert" : "status"}">${input.said.text}</p>`}
<main>${body(input)}</main></body></html>`.text
