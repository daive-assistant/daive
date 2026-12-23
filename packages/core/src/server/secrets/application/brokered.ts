import { SecretRefused } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http"
import { namesInHeaders } from "../../../keeper/index.ts"
import type { Keeper } from "../ports/Keeper.ts"

const bodyOf = (
  request: HttpClientRequest.HttpClientRequest,
): Effect.Effect<Uint8Array | null, SecretRefused> => {
  const { body } = request
  switch (body._tag) {
    case "Empty":
      return Effect.succeed(null)
    case "Uint8Array":
      return Effect.succeed(body.body)
    case "Raw":
      if (typeof body.body === "string") return Effect.succeed(Buffer.from(body.body, "utf8"))
      if (body.body instanceof Uint8Array) return Effect.succeed(body.body)
  }
  // A form or a stream is not read here: what goes to the keeper is whole.
  return Effect.fail(new SecretRefused({ code: "bad-request" }))
}

/** The statuses whose answer has no body: a `Response` refuses one, even empty. */
const BODILESS = new Set([204, 205, 304])

/**
 * The `HttpClient` of the plugin `id`: a request that names a secret in its headers
 * (`Bearer {{token}}`) is made by the keeper, as this plugin's; any other goes by `client`. A
 * refusal of the keeper is a transport error whose cause is the `SecretRefused`.
 */
export const brokered = (
  client: HttpClient.HttpClient,
  keeper: Pick<Keeper["Service"], "send">,
  id: string,
): HttpClient.HttpClient =>
  HttpClient.transform(client, (response, request) => {
    if (namesInHeaders(request.headers).length === 0) return response
    return Effect.gen(function* () {
      const url = HttpClientRequest.toUrl(request)
      const body = yield* bodyOf(request)
      const { body: sent } = request
      const type = "contentType" in sent ? sent.contentType : undefined
      const answer = yield* keeper.send(
        {
          caller: { kind: "plugin", id },
          method: request.method,
          url: url._tag === "Some" ? url.value.href : request.url,
          // Copied, always: written as JSON, Effect's own `Headers` hide what `authorization` says,
          // and so the name of the secret.
          headers: { ...(type === undefined ? {} : { "content-type": type }), ...request.headers },
        },
        body,
      )
      return HttpClientResponse.fromWeb(
        request,
        new Response(
          BODILESS.has(answer.status) ? null : (answer.body as Uint8Array<ArrayBuffer>),
          { status: answer.status, headers: answer.headers },
        ),
      )
    }).pipe(
      Effect.mapError(
        (refused) =>
          new HttpClientError.HttpClientError({
            reason: new HttpClientError.TransportError({ request, cause: refused }),
          }),
      ),
    )
  })
