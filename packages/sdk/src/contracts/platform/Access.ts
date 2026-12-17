/**
 * How the web interface proves it is the page this run of Daive handed its access token to. The
 * token is made once for each start and reaches the page by the link the `daive` command prints
 * (`#access=<token>`, a fragment: never sent to a server). Every RPC and every request that is not
 * a plain read asks for it.
 */

/** The key of the token in the link's fragment: `http://localhost:<port>/#access=<token>`. */
export const ACCESS_LINK_KEY = "access"

/** The subprotocol a page's WebSocket offers first: the one the server answers with. */
export const ACCESS_PROTOCOL = "daive"

/**
 * What the token follows as a WebSocket subprotocol, `daive.access.<token>`: a page cannot set the
 * headers of a WebSocket, only its subprotocols. A program may send `Authorization: Bearer
 * <token>` instead.
 */
export const ACCESS_TOKEN_PROTOCOL_PREFIX = "daive.access."

/** Answers 204 to a request that carries this run's token, 401 to any other. */
export const ACCESS_CHECK_PATH = "/rpc/access"
