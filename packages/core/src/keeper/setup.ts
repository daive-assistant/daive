import { createInterface } from "node:readline"
import { readOrders } from "./fromPipe.ts"
import { GestureRefused, KeeperCore, keeperCode, storageIn } from "./index.ts"
import type { SetupOrders } from "./orders.ts"

/**
 * The keeper of a project being installed (`daive setup`): it makes its vault with what I type in
 * my terminal, before any Daive runs. Like the real one it is a process of its own, which loads the
 * code of the bridges and no other of a plugin; it serves nothing. It says first what the bridges
 * ask, then does one gesture per line it reads, each answered by one line, never with a value.
 *
 * It only ever makes a new vault: one that is there is opened on its own page.
 */

type Gesture =
  | { readonly do: "create"; readonly phrase: string }
  | {
      readonly do: "bridge"
      readonly type: string
      readonly label: string
      readonly fields: Readonly<Record<string, string>>
    }
  | {
      readonly do: "secret"
      readonly owner: string
      readonly name: string
      readonly value: string | null
      readonly from: { readonly bridge: string; readonly reference: string } | null
      readonly to: string
    }

const say = (value: unknown) => process.stdout.write(`${JSON.stringify(value)}\n`)

const WHY = {
  refused: "The bridge refused your credentials.",
  unreachable: "The bridge does not answer.",
} as const

const orders = (await readOrders()) as SetupOrders
const code = keeperCode(orders.bridges)
const core = new KeeperCore({ storage: storageIn(orders.home), code, page: () => null })
await core.start()

let phrase: string | null = null

const act = async (gesture: Gesture): Promise<Readonly<Record<string, unknown>>> => {
  if (gesture.do === "create") {
    await core.create(gesture.phrase)
    phrase = gesture.phrase
    return {}
  }
  if (phrase === null) throw new GestureRefused("Choose a passphrase first.")
  if (gesture.do === "bridge") {
    const before = new Set(core.state().bridges.map(({ id }) => id))
    await core.addBridge(phrase, gesture.type, gesture.label, gesture.fields)
    const added = core.state().bridges.find(({ id }) => !before.has(id))
    if (added === undefined) throw new GestureRefused("The bridge was not added.")
    const problem = await core.testBridge(added.id)
    if (problem === null) return { id: added.id }
    // One that does not open is not kept: it is typed again, or added later on the vault's page.
    await core.removeBridge(phrase, added.id)
    throw new GestureRefused(problem === "refused" ? WHY.refused : WHY.unreachable)
  }
  const { owner, name, value, from, to } = gesture
  await core.setSecret(phrase, {
    owner,
    name,
    value,
    from,
    destinations: [to],
    claude: false,
    ask: false,
  })
  return {}
}

if (core.state().lock !== "new") say({ vault: "there", bridges: [] })
else {
  const types = await code.load()
  say({
    vault: "new",
    bridges: [...types].map(([type, { label, fields, reference }]) => ({
      type,
      label,
      fields,
      reference,
    })),
  })
  for await (const line of createInterface({ input: process.stdin })) {
    try {
      say({ ok: true, ...(await act(JSON.parse(line) as Gesture)) })
    } catch (error) {
      // Never what else failed: a message of Node may quote what I typed.
      say({
        ok: false,
        why: error instanceof GestureRefused ? error.message : "The vault failed.",
      })
    }
  }
}
core.lock()
