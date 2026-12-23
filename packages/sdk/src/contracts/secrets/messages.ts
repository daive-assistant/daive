import { defineMessages } from "../../i18n/index.ts"
import type { Text } from "../values/Text.ts"
import type { BridgeProblem, SecretRefused } from "./Vault.ts"

/** What Daive says of the vault and of the requests that name a secret, namespace `core.secrets`. */
export const SecretsMessages = defineMessages("core.secrets", {
  en: {
    locked: "The vault is locked: unlock it, then try again.",
    unknown: (p: { name: string }) => `The vault has no secret ${p.name}.`,
    destination: (p: { name: string; origin: string }) =>
      `The secret ${p.name} may not be sent to ${p.origin}: I accept each address on the vault's page.`,
    insecure: (p: { origin: string }) =>
      `${p.origin} is not https: a secret would travel in clear.`,
    placement: "A secret goes in a header of a request, never in its address.",
    badRequest: "This is not a request the vault can send.",
    notForClaude: (p: { name: string }) =>
      `The secret ${p.name} is not for Claude: I can change that on the vault's page.`,
    confirm: "This request needs my yes.",
    network: (p: { detail: string }) => `The service did not answer (${p.detail}).`,
    tooLarge: "The answer is too large.",
    redirects: "The service sends the request round in circles.",
    undeclared: (p: { name: string }) =>
      `The script does not declare the secret ${p.name}: add it to its "secrets".`,
    unnamed:
      "This request names no secret in its headers: write {{NAME}} there, or use the usual fetch.",
    "bridge.missing": (p: { name: string }) => `The bridge of ${p.name} finds no such secret.`,
    "bridge.refused": (p: { name: string }) =>
      `The bridge of ${p.name} refuses the credentials I gave it.`,
    "bridge.unreachable": (p: { name: string }) => `The bridge of ${p.name} does not answer.`,
    "bridge.unusable": (p: { name: string }) =>
      `What the bridge gives for ${p.name} cannot be used: too short, or not one line of text.`,
    "bridge.unknown": (p: { name: string }) =>
      `The project no longer lists the plugin the bridge of ${p.name} comes from.`,
    "tool.list": "Lists the secrets it may use",
    "tool.read": "Reads with a secret",
    "tool.write": "Sends with a secret",
    "card.send": (p: { method: string }) => `Send this ${p.method} request`,
    "card.request": "Request",
    "card.body": "Body",
    "card.secrets": "Secrets used",
    "card.binary": (p: { bytes: number }) => `${p.bytes} bytes that are not text`,
  },
})

const BRIDGES = {
  missing: "bridge.missing",
  refused: "bridge.refused",
  unreachable: "bridge.unreachable",
  unusable: "bridge.unusable",
  "unknown-type": "bridge.unknown",
} as const satisfies Record<BridgeProblem, string>

/** Why, in one sentence. */
export const secretRefusedText = (refused: SecretRefused): Text => {
  const say = SecretsMessages.text
  const name = refused.secret ?? "?"
  const origin = refused.origin ?? "?"
  switch (refused.code) {
    case "locked":
      return say("locked")
    case "unknown-secret":
      return say("unknown", { name })
    case "destination":
      return say("destination", { name, origin })
    case "insecure":
      return say("insecure", { origin })
    case "placement":
      return say("placement")
    case "bad-request":
      return say("badRequest")
    case "not-for-claude":
      return say("notForClaude", { name })
    case "confirm":
      return say("confirm")
    case "bridge":
      return say(BRIDGES[refused.problem ?? "unreachable"], { name })
    case "network":
      return say("network", { detail: refused.detail ?? "unknown" })
    case "too-large":
      return say("tooLarge")
    case "too-many-redirects":
      return say("redirects")
  }
}
