import { randomBytes, timingSafeEqual } from "node:crypto"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { GestureRefused, type KeeperCore } from "./KeeperCore.ts"
import { pageOf } from "./page.ts"
import {
  type BrokeredRequest,
  ENVELOPE_HEADER,
  fromEnvelope,
  RefusedError,
  SERVER_PATHS,
  toEnvelope,
  type Use,
} from "./protocol.ts"

/** The most a form of the page, or an order of the server without its body, may weigh. */
const FORM_BYTES = 256 * 1024
/** The body of a request to send. */
const BODY_BYTES = 64 * 1024 * 1024

export interface KeeperServer {
  readonly port: number
  readonly close: () => Promise<void>
}

export interface ServeOptions {
  readonly core: KeeperCore
  readonly port: number
  /** What the server proves itself with; `null`: the server talks to the core in its own process. */
  readonly key: string | null
}

class TooLarge extends Error {}

const readBody = async (request: IncomingMessage, most: number): Promise<Buffer> => {
  const chunks: Array<Buffer> = []
  let size = 0
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.byteLength
    if (size > most) throw new TooLarge()
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

const sameText = (a: string, b: string): boolean => {
  const [one, other] = [Buffer.from(a), Buffer.from(b)]
  return one.length === other.length && timingSafeEqual(one, other)
}

const linesOf = (text: string): ReadonlyArray<string> =>
  text
    .split(/\s+/)
    .map((line) => line.trim())
    .filter((line) => line !== "")

/** The gestures of the page, by the address of their form: each gives the sentence it ends with. */
const gestures = (
  core: KeeperCore,
): Readonly<Record<string, (form: URLSearchParams) => Promise<string>>> => {
  const of = (form: URLSearchParams, name: string) => form.get(name) ?? ""
  const phraseIn = (form: URLSearchParams) => of(form, "phrase")
  const newPhraseIn = (form: URLSearchParams) => {
    if (of(form, "next") !== of(form, "again")) {
      throw new GestureRefused("You typed two different passphrases.")
    }
    return of(form, "next")
  }
  const pendingIn = (form: URLSearchParams) => ({
    owner: of(form, "owner"),
    name: of(form, "name"),
    origin: of(form, "origin"),
  })
  return {
    "/create": async (form) => {
      await core.create(newPhraseIn(form))
      return "Your vault is ready, and open."
    },
    "/unlock": async (form) => {
      await core.unlock(phraseIn(form), of(form, "seen"))
      return "The vault is open until Daive stops, or until you lock it."
    },
    "/lock": async () => {
      core.lock()
      return "The vault is locked."
    },
    "/phrase": async (form) => {
      await core.changePhrase(phraseIn(form), newPhraseIn(form))
      return "Your passphrase is changed."
    },
    "/secrets/set": async (form) => {
      const bridge = of(form, "bridge")
      const value = of(form, "value")
      await core.setSecret(phraseIn(form), {
        owner: of(form, "owner"),
        name: of(form, "name").trim(),
        value: value === "" ? null : value,
        from: bridge === "" ? null : { bridge, reference: of(form, "reference").trim() },
        destinations: linesOf(of(form, "destinations")),
        claude: of(form, "claude") === "yes",
        ask: of(form, "ask") === "yes",
      })
      return `${of(form, "name").trim()} is in the vault.`
    },
    "/secrets/remove": async (form) => {
      await core.removeSecret(phraseIn(form), of(form, "owner"), of(form, "name"))
      return `${of(form, "name")} is deleted.`
    },
    "/destinations/accept": async (form) => {
      await core.acceptDestination(phraseIn(form), pendingIn(form))
      return `${of(form, "name")} may go to ${of(form, "origin")}.`
    },
    "/destinations/refuse": async (form) => {
      core.dismiss(pendingIn(form))
      return "Refused: nothing leaves."
    },
    "/uses/approve": async (form) => {
      await core.approveUse(phraseIn(form), of(form, "user"), of(form, "digest"))
      return `${of(form, "user")} may use them, as it is now.`
    },
    "/uses/refuse": async (form) => {
      core.dismiss({ user: of(form, "user") })
      return "Refused: it asks you at each use."
    },
    "/uses/revoke": async (form) => {
      await core.revokeUse(phraseIn(form), of(form, "user"))
      return `${of(form, "user")} asks you again.`
    },
    "/bridges/add": async (form) => {
      const fields = [...form].flatMap(
        ([name, value]): ReadonlyArray<[string, string]> =>
          name.startsWith("field.") ? [[name.slice("field.".length), value]] : [],
      )
      await core.addBridge(
        phraseIn(form),
        of(form, "type"),
        of(form, "label"),
        Object.fromEntries(fields),
      )
      return "The bridge is added. Test it, then name a secret it gives."
    },
    "/bridges/test": async (form) => {
      const problem = await core.testBridge(of(form, "id"))
      if (problem !== null) throw new GestureRefused("The bridge did not open: see why below.")
      return "The bridge answers."
    },
    "/bridges/remove": async (form) => {
      await core.removeBridge(phraseIn(form), of(form, "id"))
      return "The bridge is removed."
    },
    "/plain/take": async (form) => {
      await core.takePlain(phraseIn(form))
      return "They are in the vault, and their file is deleted."
    },
    "/plain/drop": async () => {
      core.dropPlain()
      return "The file is deleted."
    },
  }
}

/**
 * The keeper on `127.0.0.1`: its page, for me, and what the server asks, behind the key both were
 * handed. A page of another address reaches neither: its `Host` or its `Origin` is not this one.
 */
export const serveKeeper = async ({ core, port, key }: ServeOptions): Promise<KeeperServer> => {
  const forms = gestures(core)
  /** What the last gestures said, each shown once, after the redirect that ends its form. */
  const said = new Map<string, { readonly text: string; readonly wrong: boolean }>()
  let listening = port

  const page = (url: URL, response: ServerResponse) => {
    const id = url.searchParams.get("said") ?? ""
    const nonce = randomBytes(16).toString("base64")
    const state = core.state()
    const text = pageOf(
      {
        state,
        broken: core.broken,
        types: core.types,
        theatre: core.theatre,
        prefill: {
          owner: url.searchParams.get("owner") ?? "",
          name: url.searchParams.get("name") ?? "",
          to: url.searchParams.get("to") ?? "",
        },
        said: said.get(id) ?? null,
      },
      nonce,
    )
    said.delete(id)
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
      "cross-origin-opener-policy": "same-origin",
      "referrer-policy": "same-origin",
      "x-content-type-options": "nosniff",
    })
    response.end(text)
  }

  const gesture = async (path: string, request: IncomingMessage, response: ServerResponse) => {
    const act = forms[path]
    if (act === undefined) return plain(response, 404, "Not found")
    const form = new URLSearchParams((await readBody(request, FORM_BYTES)).toString("utf8"))
    const id = randomBytes(9).toString("base64url")
    try {
      said.set(id, { text: await act(form), wrong: false })
    } catch (error) {
      if (!(error instanceof GestureRefused) && !(error instanceof RefusedError)) throw error
      said.set(id, {
        text: error instanceof GestureRefused ? error.message : "The vault is locked.",
        wrong: true,
      })
    }
    if (said.size > 32) said.delete([...said.keys()][0] ?? "")
    response.writeHead(303, { location: `/?said=${id}`, "cache-control": "no-store" })
    response.end()
  }

  const watch = (response: ServerResponse) => {
    response.writeHead(200, { "content-type": "application/x-ndjson" })
    const tell = () => response.write(`${JSON.stringify(core.state())}\n`)
    tell()
    const stop = core.onChange(tell)
    response.on("close", stop)
  }

  const asked = async (path: string, request: IncomingMessage, response: ServerResponse) => {
    const given = request.headers[ENVELOPE_HEADER]
    const envelope = typeof given === "string" ? fromEnvelope(given) : null
    switch (path) {
      case SERVER_PATHS.state:
        return watch(response)
      case SERVER_PATHS.judge:
        return json(response, { verdict: core.judge(envelope as BrokeredRequest) })
      case SERVER_PATHS.use:
        core.requestUse(envelope as Use)
        return json(response, {})
      case SERVER_PATHS.lock:
        core.lock()
        return json(response, {})
      case SERVER_PATHS.test:
        return json(response, {
          problem: await core.testBridge((envelope as { readonly id: string }).id),
        })
      case SERVER_PATHS.send: {
        const gone = new AbortController()
        response.on("close", () => gone.abort())
        const body = await readBody(request, BODY_BYTES)
        const answer = await core.send(
          envelope as BrokeredRequest,
          body.byteLength === 0 ? null : body,
          gone.signal,
        )
        response.writeHead(200, {
          [ENVELOPE_HEADER]: toEnvelope({ status: answer.status, headers: answer.headers }),
          "content-length": answer.body.byteLength,
        })
        response.end(answer.body)
        return
      }
      default:
        return plain(response, 404, "Not found")
    }
  }

  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    const host = request.headers.host ?? ""
    // Never `localhost`: another program could listen on `::1`, where that name may lead, and ask
    // for my passphrase in this page's place.
    if (host !== `127.0.0.1:${listening}`) {
      return plain(response, 403, "Not here")
    }
    const url = new URL(request.url ?? "/", `http://${host}`)
    if (url.pathname.startsWith("/server/")) {
      const given = request.headers.authorization ?? ""
      if (
        key === null ||
        request.headers.origin !== undefined ||
        !sameText(given, `Bearer ${key}`)
      ) {
        return plain(response, 403, "Not here")
      }
      return asked(url.pathname, request, response)
    }
    if (request.method === "GET" && url.pathname === "/") return page(url, response)
    if (request.method === "POST") {
      if (request.headers.origin !== `http://${host}`) return plain(response, 403, "Not here")
      return gesture(url.pathname, request, response)
    }
    return plain(response, 404, "Not found")
  }

  const server = createServer((request, response) => {
    answer(request, response).catch((error: unknown) => {
      if (response.headersSent) return response.destroy()
      if (error instanceof RefusedError) return json(response, error.refusal, 409)
      if (error instanceof TooLarge) return json(response, { code: "too-large" }, 409)
      // Never what failed: a message of Node may quote a header, and so a value.
      return plain(response, 500, "The keeper failed.")
    })
  })
  // A watch of the state stays open as long as the server lives.
  server.requestTimeout = 0
  await new Promise<void>((done, failed) => {
    server.once("error", failed)
    server.listen(port, "127.0.0.1", () => {
      server.off("error", failed)
      done()
    })
  })
  listening = (server.address() as AddressInfo).port
  return {
    port: listening,
    close: () =>
      new Promise((done) => {
        server.close(() => done())
        server.closeAllConnections()
      }),
  }
}

const plain = (response: ServerResponse, status: number, text: string): void => {
  response.writeHead(status, { "content-type": "text/plain; charset=utf-8" })
  response.end(text)
}

const json = (response: ServerResponse, value: unknown, status = 200): void => {
  response.writeHead(status, { "content-type": "application/json" })
  response.end(JSON.stringify(value))
}
