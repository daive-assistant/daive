/**
 * Infisical, read with a machine identity (Universal Auth). It runs in the keeper, beside the
 * values: Node alone. It only reads, one secret at a time, and keeps nothing but the token of its
 * session, in memory.
 */

type Settings = Readonly<Record<string, string>>
type Problem = "missing" | "refused" | "unreachable"
type Read = { readonly value: string } | { readonly problem: Problem }

/** Renewed before it expires, so that no read meets an old one. */
const RENEWED_AT = 0.8

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"])

/** `settings.url` as an address without a path to end with, `null` when it is not one. */
const baseOf = (text: string): string | null => {
  const url = URL.canParse(text) ? new URL(text) : null
  if (url === null || url.username !== "" || url.search !== "" || url.hash !== "") return null
  return url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK.has(url.hostname))
    ? `${url.origin}${url.pathname.replace(/\/+$/, "")}`
    : null
}

/** `dev/daive/GITLAB_TOKEN`: the environment, the folder when there is one, the secret's name. */
export const referenceOf = (text: string) => {
  const parts = text.split("/").filter((part) => part !== "")
  const environment = parts[0]
  const name = parts.at(-1)
  return environment === undefined || name === undefined || parts.length < 2
    ? null
    : { environment, name, folder: `/${parts.slice(1, -1).join("/")}` }
}

const jsonOf = async (response: Response): Promise<Readonly<Record<string, unknown>>> => {
  const body: unknown = await response.json()
  return typeof body === "object" && body !== null ? { ...body } : {}
}

/** What a refusal of the service says of the secret, or of my credentials. */
const problemOf = (status: number): Problem =>
  status === 404
    ? "missing"
    : status === 429 || status >= 500 || status < 400
      ? "unreachable"
      : "refused"

const open = (settings: Settings) => {
  const base = baseOf(settings.url ?? "")
  let session: { readonly token: string; readonly until: number } | null = null
  let opening: Promise<Problem | null> | null = null
  /** Refused once: three refusals in a row lock the identity, so only a test asks again. */
  let refused = false

  const ask = (path: string, init: RequestInit) =>
    // A redirect would carry the credentials where I did not send them.
    fetch(`${base}${path}`, { ...init, redirect: "error" })

  const login = async (signal: AbortSignal): Promise<Problem | null> => {
    session = null
    const response = await ask("/api/v1/auth/universal-auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ clientId: settings.clientId, clientSecret: settings.clientSecret }),
      signal,
    })
    if (!response.ok) {
      const problem = problemOf(response.status) === "unreachable" ? "unreachable" : "refused"
      refused = problem === "refused"
      return problem
    }
    const { accessToken, expiresIn } = await jsonOf(response)
    if (typeof accessToken !== "string") return "unreachable"
    const seconds = typeof expiresIn === "number" ? expiresIn : 0
    session = { token: accessToken, until: Date.now() + seconds * 1000 * RENEWED_AT }
    return null
  }

  /** One login at a time, whoever waits for it. */
  const signIn = (signal: AbortSignal): Promise<Problem | null> => {
    opening ??= login(signal)
      .catch((): Problem => "unreachable")
      .finally(() => {
        opening = null
      })
    return opening
  }

  const get = (path: string, signal: AbortSignal) =>
    ask(path, { headers: { authorization: `Bearer ${session?.token}` }, signal })

  const read = async (reference: string, signal: AbortSignal): Promise<Read> => {
    const named = referenceOf(reference)
    if (named === null) return { problem: "missing" }
    if (refused) return { problem: "refused" }
    if (session === null || Date.now() >= session.until) {
      const problem = await signIn(signal)
      if (problem !== null) return { problem }
    }
    const query = new URLSearchParams({
      projectId: settings.projectId ?? "",
      environment: named.environment,
      secretPath: named.folder,
    })
    const path = `/api/v4/secrets/${encodeURIComponent(named.name)}?${query}`
    let response = await get(path, signal)
    if (response.status === 401) {
      // The token was taken back before its time: one more login, never two.
      const problem = await signIn(signal)
      if (problem !== null) return { problem }
      response = await get(path, signal)
    }
    if (!response.ok) return { problem: problemOf(response.status) }
    const { secret } = await jsonOf(response)
    if (typeof secret !== "object" || secret === null) return { problem: "unreachable" }
    // The identity may list it but not read it: what comes back is a mask.
    if ("secretValueHidden" in secret && secret.secretValueHidden === true) {
      return { problem: "refused" }
    }
    return "secretValue" in secret && typeof secret.secretValue === "string"
      ? { value: secret.secretValue }
      : { problem: "unreachable" }
  }

  return {
    read: (reference: string, signal: AbortSignal) =>
      read(reference, signal).catch((): Read => ({ problem: "unreachable" })),
    test: async (signal: AbortSignal) => {
      refused = false
      return { problem: await signIn(signal) }
    },
  }
}

/** The type of bridge « Infisical », as the vault's page asks for it. */
export const infisical = {
  type: "infisical",
  label: "Infisical",
  fields: [
    {
      name: "url",
      label: "Address",
      default: "https://app.infisical.com",
      help: "https://eu.infisical.com in Europe, or the address of your own.",
    },
    { name: "projectId", label: "Project ID", help: "In the project's settings." },
    {
      name: "clientId",
      label: "Client ID",
      help: "Of a machine identity with Universal Auth, which can read this project's secrets.",
    },
    { name: "clientSecret", label: "Client secret", secret: true },
  ],
  reference: {
    label: "Its address in Infisical",
    help: "The environment, the folder and the name: dev/daive/GITLAB_TOKEN.",
  },
  check: (settings: Settings) =>
    baseOf(settings.url ?? "") === null
      ? "The address starts with https:// and holds no query."
      : null,
  open,
}
