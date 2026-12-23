import {
  coreCatalogs,
  literal,
  type OperationPreview,
  type SecretRefused,
  SecretsMessages,
  secretRefusedText,
  type Text,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { namesInHeaders } from "../../../keeper/index.ts"

/** The operation a card of a request that names a secret is about. */
export const SECRET_REQUEST = "core.secret_request"

const sentences = new CatalogRegistry({ warn: () => undefined })
for (const catalog of coreCatalogs) sentences.register(catalog)

/** `text` in English: what a model or a script reads. */
export const inEnglish = (text: Text): string => sentences.render(text, "en")

/** Why a request did not leave, in English. */
export const refusedWords = (refused: SecretRefused): string =>
  inEnglish(secretRefusedText(refused))

const textOf = (body: Uint8Array): string | null => {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(body)
    return text.includes("\0") ? null : text
  } catch {
    return null
  }
}

/** What I say yes to: the request as it is written, `{{NAME}}` in place of each value. */
export const requestCardOf = (request: {
  readonly method: string
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
  readonly body: Uint8Array | null
}): OperationPreview => {
  const say = SecretsMessages.text
  const { method, url, headers, body } = request
  const text = body === null || body.length === 0 ? null : textOf(body)
  return {
    operation: SECRET_REQUEST,
    label: say("card.send", { method }),
    target: null,
    text,
    facts: [
      { label: say("card.request"), value: `${method} ${url}` },
      ...Object.entries(headers).map(([name, value]) => ({ label: literal(name), value })),
      ...(body !== null && body.length > 0 && text === null
        ? [
            {
              label: say("card.body"),
              value: inEnglish(say("card.binary", { bytes: body.length })),
            },
          ]
        : []),
      { label: say("card.secrets"), value: namesInHeaders(headers).join(", ") },
    ],
  }
}
