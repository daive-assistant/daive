import { Schema } from "effect"

/** The core's tools that use a secret of mine without giving it, as a session calls them. */
export const LIST_SECRETS_TOOL_NAME = "core_list_secrets"
export const READ_WITH_SECRET_TOOL_NAME = "core_read_with_secret"
export const WRITE_WITH_SECRET_TOOL_NAME = "core_write_with_secret"

const Url = Schema.String.annotate({
  description: "The whole address, https, at an origin the secret is allowed to go to.",
})

const Headers = Schema.Record(Schema.String, Schema.String).annotate({
  description:
    'By name. A secret is named, never given: { "Authorization": "Bearer {{ACME_TOKEN}}" }. For basic auth, write "Basic user:{{NAME}}" in clear.',
})

export const ListSecretsParameters = Schema.Struct({})
export type ListSecretsParameters = typeof ListSecretsParameters.Type

export const ReadWithSecretParameters = Schema.Struct({ url: Url, headers: Headers })
export type ReadWithSecretParameters = typeof ReadWithSecretParameters.Type

export const WriteWithSecretParameters = Schema.Struct({
  method: Schema.Literals(["POST", "PUT", "PATCH", "DELETE"]),
  url: Url,
  headers: Headers,
  body: Schema.optionalKey(
    Schema.String.annotate({ description: "As it is sent; set its content-type." }),
  ),
})
export type WriteWithSecretParameters = typeof WriteWithSecretParameters.Type
