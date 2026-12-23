import { randomBytes, randomUUID } from "node:crypto"
import type { BridgeType, OpenBridge } from "./bridge.ts"
import { type Answered, isRead, sendWith } from "./broker.ts"
import { changesBetween, type KeeperCode } from "./code.ts"
import { SECRET_MIN_LENGTH } from "./mask.ts"
import { addressOf, isLoopback, isSafe, originOf } from "./origins.ts"
import { namesIn, namesInHeaders } from "./placeholders.ts"
import {
  type BridgeProblem,
  type BridgeState,
  type BrokeredRequest,
  type KeeperState,
  MINE,
  MY_SECRET_NAME,
  type PendingDestination,
  RefusedError,
  type SecretSource,
  type SecretState,
  type Use,
  type Verdict,
} from "./protocol.ts"
import { deriveKey, KDF_COST, KEY_BYTES, newKdf, sameKey, seal, unseal } from "./seal.ts"
import { isDeclared } from "./uses.ts"
import {
  EMPTY_CONTENT,
  type KeptBridge,
  type KeptSecret,
  readPlainSecrets,
  readVaultFile,
  type VaultContent,
  type VaultFile,
  type VaultStorage,
  VaultUnreadable,
} from "./vaultFile.ts"

/** The shortest passphrase: a guess costs half a second, so its length is what protects it. */
export const PHRASE_MIN_LENGTH = 12

/** How long a value a bridge gave is used before it is read again. */
const REREAD_MS = 60 * 60 * 1000

/** The longest one request may take. */
const SEND_MS = 10 * 60 * 1000

const BRIDGE_MS = 30 * 1000

/** After wrong passphrases, what the next one waits: twice as long each time. */
const waitAfter = (wrong: number): number =>
  wrong < 3 ? 0 : Math.min(30_000, 1_000 * 2 ** (wrong - 3))

/** The passphrases that may wait to be tried; one more is told to come back. */
const TRIES_AT_ONCE = 4

const KEY_PURPOSE = "daive-vault-key-1"
const CONTENT_PURPOSE = "daive-vault-content-1"

/** A gesture of mine that was not done: `message` is the sentence the page shows. */
export class GestureRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = "GestureRefused"
  }
}

export interface KeeperOptions {
  readonly storage: VaultStorage
  readonly code: KeeperCode
  /** The address of its page, once it is served. */
  readonly page: () => string | null
  /**
   * A sandbox or a test: its secrets are fakes, so it opens by itself, asks for no passphrase, and
   * lets them reach this machine's own ports without asking.
   */
  readonly theatre?: boolean
  readonly fetch?: typeof globalThis.fetch
  readonly now?: () => number
  readonly cost?: { readonly N: number; readonly r: number; readonly p: number }
}

/** What I say of a secret when I add it or change it. */
export interface SecretGesture {
  readonly owner: string
  readonly name: string
  /** `null` keeps the value it has. */
  readonly value: string | null
  readonly from: SecretSource | null
  readonly destinations: ReadonlyArray<string>
  readonly claude: boolean
  readonly ask: boolean
}

/** What is held while the vault is open, dropped whole when it locks. */
interface Opened {
  readonly key: Buffer
  readonly file: VaultFile
  content: VaultContent
  readonly closing: AbortController
  readonly types: ReadonlyMap<string, BridgeType>
  readonly bridges: Map<string, OpenBridge>
  /** The values the bridges gave, by `<owner>/<name>`. */
  readonly read: Map<string, { readonly value: string; readonly at: number }>
  readonly reading: Map<string, Promise<string>>
}

interface Answers {
  readonly problem: BridgeProblem | null
  readonly at: number | null
}

const idOf = (owner: string, name: string): string => `${owner}/${name}`

/**
 * The vault, and the one place its values are used. My gestures ask for the passphrase each time,
 * but locking; the server's requests name a secret and get an answer without it.
 */
export class KeeperCore {
  readonly #options: KeeperOptions
  readonly #fetch: typeof globalThis.fetch
  readonly #now: () => number
  readonly #listeners = new Set<() => void>()
  #opened: Opened | null = null
  /** Why the vault's file does not read; nothing is ever written over it. */
  #broken: string | null = null
  #pending: ReadonlyArray<PendingDestination> = []
  #asked: ReadonlyArray<Use> = []
  readonly #secretProblems = new Map<string, BridgeProblem | null>()
  readonly #bridgeAnswers = new Map<string, Answers>()
  #turn: Promise<unknown> = Promise.resolve()
  #wrong = 0
  #waiting = 0

  constructor(options: KeeperOptions) {
    this.#options = options
    this.#fetch = options.fetch ?? globalThis.fetch
    this.#now = options.now ?? Date.now
  }

  get theatre(): boolean {
    return this.#options.theatre === true
  }

  get broken(): string | null {
    return this.#broken
  }

  /** The types of bridge I may add; none while the vault is closed. */
  get types(): ReadonlyMap<string, BridgeType> {
    return this.#opened?.types ?? new Map()
  }

  /** Reads the file once, so that one that does not read is said; opens a sandbox's. */
  async start(): Promise<void> {
    const file = this.#file()
    if (!this.theatre) return
    if (file === null) await this.create("")
    else await this.unlock("")
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  state(): KeeperState {
    const opened = this.#opened
    const file = opened === null ? this.#file() : opened.file
    return {
      lock: opened !== null ? "open" : file === null && this.#broken === null ? "new" : "locked",
      plain: this.#options.storage.readPlain() !== null,
      page: this.#options.page(),
      secrets: (opened?.content.secrets ?? [])
        .map((one) => this.#secretState(one))
        .toSorted((a, b) => idOf(a.owner, a.name).localeCompare(idOf(b.owner, b.name))),
      pending: opened === null ? [] : this.#pending,
      uses: opened?.content.uses ?? [],
      asked: opened === null ? [] : this.#asked,
      bridges: (opened?.content.bridges ?? []).map((one) => this.#bridgeState(one)),
      codeChanges:
        opened === null && file !== null
          ? changesBetween(file.code, this.#options.code.digests())
          : [],
    }
  }

  // --- my gestures ------------------------------------------------------------------------------

  /** Makes the vault, with the secrets an earlier Daive kept in clear, whose file then goes. */
  create(phrase: string): Promise<void> {
    return this.#inTurn(async () => {
      if (this.#file() !== null || this.#broken !== null) {
        throw new GestureRefused("There is a vault already: unlock it.")
      }
      this.#checkNewPhrase(phrase)
      const code = this.#options.code.digests()
      const types = await this.#options.code.load()
      const key = randomBytes(KEY_BYTES)
      const kdf = newKdf(this.#options.cost ?? KDF_COST)
      const wrapped = seal(await deriveKey(phrase, kdf), KEY_PURPOSE, key)
      const plain = this.#options.storage.readPlain()
      const content: VaultContent = {
        ...EMPTY_CONTENT,
        secrets: plain === null ? [] : readPlainSecrets(plain),
      }
      this.#open(key, { version: 1, kdf, wrapped, sealed: this.#seal(key, content), code }, types)
      this.#save(content)
      this.#options.storage.dropPlain()
      this.#changed()
    })
  }

  /**
   * Opens the vault, and takes the code that runs beside it as I saw it: changed again since the
   * page showed it (`seen`), it is shown again instead.
   */
  unlock(phrase: string, seen?: string): Promise<void> {
    return this.#inTurn(async () => {
      if (this.#opened !== null) return
      const file = this.#file()
      if (file === null) throw new GestureRefused(this.#broken ?? "There is no vault yet.")
      const code = this.#options.code.digests()
      if (seen !== undefined && seen !== JSON.stringify(changesBetween(file.code, code))) {
        throw new GestureRefused("The code changed while you were reading: look at it again.")
      }
      const key = await this.#keyWith(phrase, file)
      const text = unseal(key, CONTENT_PURPOSE, file.sealed)
      if (text === null)
        throw new GestureRefused("The vault was damaged: its content is not whole.")
      const content = JSON.parse(text.toString("utf8")) as VaultContent
      this.#open(key, { ...file, code }, await this.#options.code.load(), content)
      this.#save(content)
      this.#changed()
    })
  }

  /** Stops what is on its way and drops every value. Asks for nothing: it only takes away. */
  lock(): void {
    const opened = this.#opened
    if (opened === null) return
    this.#opened = null
    opened.closing.abort()
    opened.key.fill(0)
    opened.read.clear()
    opened.bridges.clear()
    this.#pending = []
    this.#asked = []
    this.#secretProblems.clear()
    this.#bridgeAnswers.clear()
    this.#changed()
  }

  changePhrase(phrase: string, next: string): Promise<void> {
    return this.#inTurn(async () => {
      const opened = await this.#allow(phrase)
      this.#checkNewPhrase(next)
      const kdf = newKdf(this.#options.cost ?? KDF_COST)
      const wrapped = seal(await deriveKey(next, kdf), KEY_PURPOSE, opened.key)
      this.#opened = { ...opened, file: { ...opened.file, kdf, wrapped } }
      this.#save(opened.content)
    })
  }

  setSecret(phrase: string, gesture: SecretGesture): Promise<void> {
    return this.#change(phrase, (content, opened) => {
      const { owner, name } = gesture
      if (!/^[a-z][a-z0-9-]{0,39}$/.test(owner)) throw new GestureRefused("Whose secret is it?")
      if (
        owner === MINE ? !MY_SECRET_NAME.test(name) : !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(name)
      ) {
        throw new GestureRefused(
          "A name has capital letters, digits and _ only, and starts with a letter: ACME_TOKEN.",
        )
      }
      const before = content.secrets.find((one) => one.owner === owner && one.name === name)
      const value = gesture.from === null ? (gesture.value ?? before?.value ?? null) : null
      if (gesture.from === null) {
        if (value === null) throw new GestureRefused("Type its value.")
        this.#checkValue(value)
      } else if (!content.bridges.some((one) => one.id === gesture.from?.bridge)) {
        throw new GestureRefused("Choose one of your bridges.")
      } else if (gesture.from.reference.trim() === "") {
        throw new GestureRefused("Say which secret of the bridge it is.")
      }
      const destinations = gesture.destinations.map((text) => this.#destination(text))
      opened.read.delete(idOf(owner, name))
      this.#secretProblems.delete(idOf(owner, name))
      this.#pending = this.#pending.filter(
        (one) => one.owner !== owner || one.name !== name || !destinations.includes(one.origin),
      )
      return {
        ...content,
        secrets: [
          ...content.secrets.filter((one) => one !== before),
          {
            owner,
            name,
            value,
            from: gesture.from,
            destinations: [...new Set(destinations)],
            // A plugin uses its own by itself: these two are about my scripts and Claude.
            claude: owner === MINE && gesture.claude,
            ask: owner === MINE && gesture.ask,
            updatedAt: this.#now(),
          },
        ],
      }
    })
  }

  removeSecret(phrase: string, owner: string, name: string): Promise<void> {
    return this.#change(phrase, (content, opened) => {
      opened.read.delete(idOf(owner, name))
      this.#pending = this.#pending.filter((one) => one.owner !== owner || one.name !== name)
      return {
        ...content,
        secrets: content.secrets.filter((one) => one.owner !== owner || one.name !== name),
      }
    })
  }

  /** Accepts a destination something asked for: only one that is waiting, as I saw it. */
  acceptDestination(phrase: string, wanted: PendingDestination): Promise<void> {
    return this.#change(phrase, (content) => {
      const same = (one: PendingDestination) =>
        one.owner === wanted.owner && one.name === wanted.name && one.origin === wanted.origin
      if (!this.#pending.some(same)) throw new GestureRefused("Nothing asks for it any more.")
      this.#pending = this.#pending.filter((one) => !same(one))
      return {
        ...content,
        secrets: content.secrets.map((one) =>
          one.owner === wanted.owner && one.name === wanted.name
            ? { ...one, destinations: [...new Set([...one.destinations, wanted.origin])] }
            : one,
        ),
      }
    })
  }

  /** Lets the code that asked use the secrets it names, as it is now. */
  approveUse(phrase: string, user: string, digest: string): Promise<void> {
    return this.#change(phrase, (content) => {
      const asked = this.#asked.find((one) => one.user === user && one.digest === digest)
      if (asked === undefined) {
        throw new GestureRefused("It changed since, or nothing asks for it any more.")
      }
      this.#asked = this.#asked.filter((one) => one !== asked)
      return { ...content, uses: [...content.uses.filter((one) => one.user !== user), asked] }
    })
  }

  revokeUse(phrase: string, user: string): Promise<void> {
    return this.#change(phrase, (content) => ({
      ...content,
      uses: content.uses.filter((one) => one.user !== user),
    }))
  }

  addBridge(
    phrase: string,
    type: string,
    label: string,
    given: Readonly<Record<string, string>>,
  ): Promise<void> {
    return this.#change(phrase, (content, opened) => {
      const known = opened.types.get(type)
      if (known === undefined) throw new GestureRefused("No plugin of the project knows this type.")
      const settings: Record<string, string> = {}
      const secrets: Record<string, string> = {}
      for (const field of known.fields) {
        const value = (given[field.name] ?? "").trim() || (field.default ?? "")
        if (value === "") throw new GestureRefused(`Fill in « ${field.label} ».`)
        ;(field.secret === true ? secrets : settings)[field.name] = value
      }
      const problem = known.check?.({ ...settings, ...secrets }) ?? null
      if (problem !== null) throw new GestureRefused(problem)
      const bridge: KeptBridge = {
        id: randomUUID(),
        type,
        label: label.trim() === "" ? known.label : label.trim(),
        settings,
        secrets,
      }
      return { ...content, bridges: [...content.bridges, bridge] }
    })
  }

  removeBridge(phrase: string, id: string): Promise<void> {
    return this.#change(phrase, (content, opened) => {
      if (content.secrets.some((one) => one.from?.bridge === id)) {
        throw new GestureRefused("Secrets still come from it: change or remove them first.")
      }
      opened.bridges.delete(id)
      this.#bridgeAnswers.delete(id)
      return { ...content, bridges: content.bridges.filter((one) => one.id !== id) }
    })
  }

  /** Takes in what an earlier Daive wrote in clear since, the latest value of each, and drops it. */
  takePlain(phrase: string): Promise<void> {
    return this.#change(phrase, (content) => {
      const plain = this.#options.storage.readPlain()
      if (plain === null) throw new GestureRefused("There is nothing left in clear.")
      const found = readPlainSecrets(plain)
      const merged = content.secrets.map((one) => {
        const newer = found.find(
          (other) =>
            other.owner === one.owner && other.name === one.name && other.updatedAt > one.updatedAt,
        )
        return newer === undefined
          ? one
          : { ...one, value: newer.value, from: null, updatedAt: newer.updatedAt }
      })
      const added = found.filter(
        (one) => !merged.some((kept) => kept.owner === one.owner && kept.name === one.name),
      )
      return { ...content, secrets: [...merged, ...added] }
    }).then(() => this.dropPlain())
  }

  /** Deletes what an earlier Daive kept in clear. */
  dropPlain(): void {
    this.#options.storage.dropPlain()
    this.#changed()
  }

  /** Puts aside what asked for something: it asks again when it needs it. */
  dismiss(what: PendingDestination | { readonly user: string }): void {
    if ("user" in what) this.#asked = this.#asked.filter((one) => one.user !== what.user)
    else {
      this.#pending = this.#pending.filter(
        (one) => one.owner !== what.owner || one.name !== what.name || one.origin !== what.origin,
      )
    }
    this.#changed()
  }

  // --- what the server asks ---------------------------------------------------------------------

  /** Whether the request may leave now, or must be shown to me first; refused, it says why. */
  judge(request: BrokeredRequest): Verdict {
    return this.#judged(request).verdict
  }

  async send(
    request: BrokeredRequest,
    body: Uint8Array | null,
    signal: AbortSignal,
  ): Promise<Answered> {
    const { verdict, opened, secrets } = this.#judged(request)
    if (verdict === "ask") throw new RefusedError({ code: "confirm" })
    const stop = AbortSignal.any([opened.closing.signal, signal, AbortSignal.timeout(SEND_MS)])
    const attempt = async () => {
      const values = new Map<string, string>()
      for (const secret of secrets) values.set(secret.name, await this.#valueOf(opened, secret))
      return sendWith({
        method: request.method,
        url: request.url,
        headers: request.headers,
        body,
        values,
        signal: stop,
        fetch: this.#fetch,
      })
    }
    const startedAt = this.#now()
    try {
      const answer = await attempt()
      if (answer.status !== 401) return answer
      // Refused: the value may have been changed where its bridge reads it. Read again once, and
      // sent again only when it is another: a service that says 401 did nothing.
      const before = secrets
        .filter((one) => one.from !== null)
        .flatMap((one) => {
          const held = opened.read.get(idOf(one.owner, one.name))
          return held === undefined || held.at >= startedAt ? [] : [{ one, value: held.value }]
        })
      if (before.length === 0) return answer
      for (const { one } of before) opened.read.delete(idOf(one.owner, one.name))
      let changed = false
      for (const { one, value } of before) {
        if ((await this.#valueOf(opened, one)) !== value) changed = true
      }
      return changed ? await attempt() : answer
    } catch (error) {
      if (opened.closing.signal.aborted) {
        const left = error instanceof RefusedError ? error.refusal.left : undefined
        throw new RefusedError({ code: "locked", ...(left === undefined ? {} : { left }) })
      }
      throw error
    }
  }

  /** Code of mine that names secrets asks to use them: I answer on the page. */
  requestUse(use: Use): void {
    const opened = this.#opened
    if (opened === null) throw new RefusedError({ code: "locked" })
    this.#asked = [...this.#asked.filter((one) => one.user !== use.user), use]
    this.#changed()
  }

  async testBridge(id: string): Promise<BridgeProblem | null> {
    const opened = this.#opened
    if (opened === null) throw new RefusedError({ code: "locked" })
    const kept = opened.content.bridges.find((one) => one.id === id)
    if (kept === undefined) return "missing"
    const bridge = this.#bridge(opened, kept)
    if (bridge === null) return "unknown-type"
    const said = await bridge
      .test(AbortSignal.any([opened.closing.signal, AbortSignal.timeout(BRIDGE_MS)]))
      .catch(() => ({ problem: "unreachable" }) as const)
    const problem = "problem" in said ? said.problem : null
    this.#answered(id, problem)
    this.#changed()
    return problem
  }

  // --- inside -----------------------------------------------------------------------------------

  #judged(request: BrokeredRequest) {
    const opened = this.#opened
    const { caller, headers, method } = request
    if (namesIn(request.url).length > 0 || namesIn(decoded(request.url)).length > 0) {
      throw new RefusedError({ code: "placement" })
    }
    const url = addressOf(request.url)
    if (url === null || !/^[A-Z]{3,10}$/.test(method)) {
      throw new RefusedError({ code: "bad-request" })
    }
    if (opened === null) throw new RefusedError({ code: "locked" })
    const owner = caller.kind === "plugin" ? caller.id : MINE
    const names = namesInHeaders(headers)
    if (names.length === 0) throw new RefusedError({ code: "bad-request" })
    const secrets = names.map((name) => {
      const secret = opened.content.secrets.find((one) => one.owner === owner && one.name === name)
      if (secret === undefined) throw new RefusedError({ code: "unknown-secret", secret: name })
      return secret
    })
    if (!isSafe(url)) throw new RefusedError({ code: "insecure", origin: url.origin })
    for (const secret of secrets) {
      if (caller.kind === "claude" && !secret.claude) {
        throw new RefusedError({ code: "not-for-claude", secret: secret.name })
      }
      if (secret.destinations.includes(url.origin) || (this.theatre && isLoopback(url))) continue
      // Only a plugin's address is put before me: it comes from its settings, while a script or
      // Claude may name any, and I would have it one click away.
      if (caller.kind === "plugin") this.#want(owner, secret.name, url.origin)
      throw new RefusedError({ code: "destination", secret: secret.name, origin: url.origin })
    }
    return { opened, secrets, verdict: this.#verdict(request, url, secrets, opened) }
  }

  #verdict(
    { caller, method }: BrokeredRequest,
    url: URL,
    secrets: ReadonlyArray<KeptSecret>,
    opened: Opened,
  ): Verdict {
    if (caller.kind === "plugin" || caller.confirmed) return "free"
    if (secrets.some((one) => one.ask)) return "ask"
    if (caller.kind === "claude") return isRead(method) ? "free" : "ask"
    const use = opened.content.uses.find(
      (one) => one.user === caller.user && one.digest === caller.digest,
    )
    if (use === undefined || !secrets.every((one) => use.secrets.includes(one.name))) return "ask"
    return isRead(method) || isDeclared(use.writes, method, url) ? "free" : "ask"
  }

  #want(owner: string, name: string, origin: string): void {
    if (
      this.#pending.some((one) => one.owner === owner && one.name === name && one.origin === origin)
    ) {
      return
    }
    this.#pending = [...this.#pending, { owner, name, origin }]
    this.#changed()
  }

  #valueOf(opened: Opened, secret: KeptSecret): Promise<string> {
    if (secret.value !== null) return Promise.resolve(secret.value)
    const id = idOf(secret.owner, secret.name)
    const held = opened.read.get(id)
    if (held !== undefined && this.#now() - held.at < REREAD_MS) return Promise.resolve(held.value)
    const reading = opened.reading.get(id)
    if (reading !== undefined) return reading
    const started = this.#readFrom(opened, secret).finally(() => opened.reading.delete(id))
    opened.reading.set(id, started)
    return started
  }

  async #readFrom(opened: Opened, secret: KeptSecret): Promise<string> {
    const id = idOf(secret.owner, secret.name)
    const { from } = secret
    const kept = opened.content.bridges.find((one) => one.id === from?.bridge)
    const failed = (problem: BridgeProblem) => {
      this.#secretProblems.set(id, problem)
      this.#changed()
      return new RefusedError({ code: "bridge", secret: secret.name, problem })
    }
    if (from === null || kept === undefined) throw failed("missing")
    const bridge = this.#bridge(opened, kept)
    if (bridge === null) throw failed("unknown-type")
    const said = await bridge
      .read(
        from.reference,
        AbortSignal.any([opened.closing.signal, AbortSignal.timeout(BRIDGE_MS)]),
      )
      .catch(() => ({ problem: "unreachable" }) as const)
    if (opened.closing.signal.aborted) throw new RefusedError({ code: "locked" })
    if ("problem" in said) {
      this.#answered(kept.id, said.problem === "missing" ? null : said.problem)
      const held = opened.read.get(id)
      // Out of reach, what it gave last still holds; refused or gone, it no longer does.
      if (said.problem === "unreachable" && held !== undefined) {
        this.#secretProblems.set(id, "unreachable")
        this.#changed()
        return held.value
      }
      opened.read.delete(id)
      throw failed(said.problem)
    }
    this.#answered(kept.id, null)
    if (said.value.length < SECRET_MIN_LENGTH || /[^\x20-\x7e]/.test(said.value)) {
      opened.read.delete(id)
      throw failed("unusable")
    }
    opened.read.set(id, { value: said.value, at: this.#now() })
    this.#secretProblems.set(id, null)
    this.#changed()
    return said.value
  }

  #bridge(opened: Opened, kept: KeptBridge): OpenBridge | null {
    const open = opened.bridges.get(kept.id)
    if (open !== undefined) return open
    const type = opened.types.get(kept.type)
    if (type === undefined) return null
    const made = type.open({ ...kept.settings, ...kept.secrets })
    opened.bridges.set(kept.id, made)
    return made
  }

  #answered(id: string, problem: BridgeProblem | null): void {
    const before = this.#bridgeAnswers.get(id)
    this.#bridgeAnswers.set(id, {
      problem,
      at: problem === "unreachable" ? (before?.at ?? null) : this.#now(),
    })
  }

  #secretState(one: KeptSecret): SecretState {
    return {
      owner: one.owner,
      name: one.name,
      from: one.from,
      destinations: one.destinations,
      claude: one.claude,
      ask: one.ask,
      updatedAt: one.updatedAt,
      problem: this.#secretProblems.get(idOf(one.owner, one.name)) ?? null,
    }
  }

  #bridgeState(one: KeptBridge): BridgeState {
    const known = this.#opened?.types.has(one.type) === true
    const answers = this.#bridgeAnswers.get(one.id)
    return {
      id: one.id,
      type: one.type,
      label: one.label,
      settings: one.settings,
      known,
      problem: known ? (answers?.problem ?? null) : "unknown-type",
      answeredAt: answers?.at ?? null,
    }
  }

  #destination(text: string): string {
    const origin = originOf(text)
    if (origin === null) {
      throw new GestureRefused(
        `« ${text} » is not an address a secret may go to: write https://, then the host.`,
      )
    }
    return origin
  }

  #checkValue(value: string): void {
    if (this.theatre) return
    if (value.length < SECRET_MIN_LENGTH) {
      throw new GestureRefused(`A secret has ${SECRET_MIN_LENGTH} characters at least.`)
    }
    if (/[^\x20-\x7e]/.test(value)) {
      throw new GestureRefused("This value has a character no header can carry (a line break?).")
    }
  }

  #checkNewPhrase(phrase: string): void {
    if (!this.theatre && [...phrase.trim()].length < PHRASE_MIN_LENGTH) {
      throw new GestureRefused(
        `A passphrase has ${PHRASE_MIN_LENGTH} characters at least: four words you will remember do.`,
      )
    }
  }

  #file(): VaultFile | null {
    this.#broken = null
    const text = this.#options.storage.read()
    if (text === null) return null
    try {
      return readVaultFile(text)
    } catch (error) {
      if (!(error instanceof VaultUnreadable)) throw error
      this.#broken = error.message
      return null
    }
  }

  #open(
    key: Buffer,
    file: VaultFile,
    types: ReadonlyMap<string, BridgeType>,
    content: VaultContent = EMPTY_CONTENT,
  ): void {
    this.#opened = {
      key,
      file,
      content,
      types,
      closing: new AbortController(),
      bridges: new Map(),
      read: new Map(),
      reading: new Map(),
    }
  }

  #seal(key: Buffer, content: VaultContent) {
    return seal(key, CONTENT_PURPOSE, Buffer.from(JSON.stringify(content), "utf8"))
  }

  /** On the disk first: what could not be written is not believed. */
  #save(content: VaultContent): void {
    const opened = this.#opened
    if (opened === null) return
    const file: VaultFile = { ...opened.file, sealed: this.#seal(opened.key, content) }
    this.#options.storage.write(`${JSON.stringify(file, null, 2)}\n`)
    opened.content = content
  }

  #change(
    phrase: string,
    next: (content: VaultContent, opened: Opened) => VaultContent,
  ): Promise<void> {
    return this.#inTurn(async () => {
      const opened = await this.#allow(phrase)
      this.#save(next(opened.content, opened))
      this.#changed()
    })
  }

  /** The open vault, once `phrase` proved to be mine. */
  async #allow(phrase: string): Promise<Opened> {
    const before = this.#opened
    if (before === null) throw new GestureRefused("The vault is locked.")
    const key = await this.#keyWith(phrase, before.file)
    // Locked while the passphrase was checked: nothing is done on what is no longer open.
    if (this.#opened !== before) throw new GestureRefused("The vault is locked.")
    if (!sameKey(key, before.key)) throw new GestureRefused("This is not the passphrase.")
    return before
  }

  async #keyWith(phrase: string, file: VaultFile): Promise<Buffer> {
    const wait = waitAfter(this.#wrong)
    if (wait > 0) await new Promise((done) => setTimeout(done, wait))
    const key = unseal(await deriveKey(phrase, file.kdf), KEY_PURPOSE, file.wrapped)
    if (key === null) {
      this.#wrong++
      throw new GestureRefused("This is not the passphrase.")
    }
    this.#wrong = 0
    return key
  }

  /** One gesture at a time: two never write the vault at once, and a guess waits for the last. */
  #inTurn<A>(gesture: () => Promise<A>): Promise<A> {
    if (this.#waiting >= TRIES_AT_ONCE) {
      return Promise.reject(new GestureRefused("Too many tries at once: wait a moment."))
    }
    this.#waiting++
    const done = this.#turn.then(gesture).finally(() => {
      this.#waiting--
    })
    this.#turn = done.catch(() => undefined)
    return done
  }

  #changed(): void {
    for (const listener of this.#listeners) listener()
  }
}

/** An address as the service would read it, so that `%7B%7BTOKEN%7D%7D` is seen for what it is. */
const decoded = (url: string): string => {
  try {
    return decodeURIComponent(url)
  } catch {
    return url
  }
}
