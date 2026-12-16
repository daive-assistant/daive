import { defineMessages } from "../../i18n/index.ts"

/**
 * What the core says of a plugin's connection to an outside service, namespace `core.connections`:
 * `service` is the service's name as the plugin gives it, `where` the address it reaches.
 */
export const ConnectionMessages = defineMessages("core.connections", {
  en: {
    "read.notConfigured": (p: { service: string }) => `${p.service} is not connected yet.`,
    "read.unreachable": (p: { service: string }) => `${p.service} did not answer.`,
    "read.refused": (p: { service: string }) =>
      `${p.service} refuses access: check the secret in the settings.`,
    "read.forbidden": (p: { service: string }) =>
      `${p.service} does not let me read this with this secret.`,
    "read.missing": (p: { service: string }) =>
      `This does not exist in ${p.service}, or my account cannot see it.`,
    "read.limited": (p: { service: string }) => `${p.service} limits the requests for now.`,
    "read.failed": (p: { service: string }) => `${p.service} answered with an error.`,
    "read.failedStatus": (p: { service: string; status: number }) =>
      `${p.service} answered with an error ${p.status}.`,
    "read.unexpected": (p: { service: string }) =>
      `${p.service} answered something Daive cannot read.`,
    "check.notConfigured": "Some settings are missing to connect.",
    "check.refused": (p: { service: string }) =>
      `${p.service} refuses this secret: it may have expired or been revoked.`,
    "check.unreachable": (p: { where: string }) => `${p.where} does not answer.`,
    "check.limited": (p: { service: string }) =>
      `${p.service} limits the requests of this secret for now.`,
    "check.failed": (p: { service: string }) => `${p.service} answered with an error.`,
    "check.ok": (p: { user: string }) => `Connected as ${p.user}.`,
    "check.readOnly": (p: { user: string }) =>
      `Connected as ${p.user}, read-only: Daive will write nothing.`,
  },
})
