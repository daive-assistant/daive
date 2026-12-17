import { ACCESS_CHECK_PATH } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"

/**
 * `GET /rpc/access`: 204, and nothing else. `LocalOnly` answers 401 before it is reached when the
 * request carries no token of this run, which is how the page learns that its link is stale.
 */
export const AccessCheckRoute = HttpRouter.add("GET", ACCESS_CHECK_PATH, () =>
  Effect.succeed(HttpServerResponse.empty({ status: 204 })),
)
