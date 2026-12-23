import type { LoadedPlugin, WebPlugin } from "@daive/sdk/web"
import { assert, describe, it } from "@effect/vitest"
import { Atom } from "effect/reactivity"
import { mergeSlots } from "./slots.ts"

const Icon = () => null
const Card = () => null
const text = (literal: string) => ({ literal })

const plugin = (id: string, web: Omit<WebPlugin, "id">): LoadedPlugin => ({
  id,
  name: id,
  web: { ...web, id },
})

const merged = (plugins: ReadonlyArray<LoadedPlugin>) => {
  const told: Array<string> = []
  const slots = mergeSlots(plugins, (message) => told.push(message))
  return { slots, told }
}

describe("mergeSlots", () => {
  it("keys a plugin's notification cards by its id and the kind, never another's", () => {
    const { slots, told } = merged([
      plugin("acme", { notificationCards: { pipelineFailed: Card, merged: Card } }),
      plugin("zeta", { notificationCards: { pipelineFailed: Card } }),
    ])
    assert.deepStrictEqual([...slots.notificationCards.keys()].sort(), [
      "acme/merged",
      "acme/pipelineFailed",
      "zeta/pipelineFailed",
    ])
    assert.strictEqual(slots.notificationCards.get("zeta/pipelineFailed")?.plugin, "zeta")
    assert.deepStrictEqual(told, [])
  })

  it("gathers every plugin's pages and entries, with the plugin they come from", () => {
    const { slots, told } = merged([
      plugin("acme", {
        pages: [{ path: "/", component: Card, title: text("Acme") }],
        navigation: [{ label: text("Acme"), icon: Icon }],
      }),
      plugin("zeta", {
        navigation: [{ label: text("Zeta"), icon: Icon, category: "tooling" }],
      }),
    ])
    assert.deepStrictEqual(
      slots.navigation.map(({ plugin }) => plugin),
      ["acme", "zeta"],
    )
    assert.strictEqual(slots.pages[0]?.plugin, "acme")
    assert.deepStrictEqual(told, [])
  })

  it("leaves out palette groups outside the plugin's namespace, and tells of them", () => {
    const { slots, told } = merged([
      plugin("acme", {
        palette: [
          { id: "acme.items", group: text("Items"), icon: Icon, search: () => null as never },
          { id: "items", group: text("Items"), icon: Icon, search: () => null as never },
        ],
      }),
    ])
    assert.deepStrictEqual(
      slots.palette.map(({ value }) => value.id),
      ["acme.items"],
    )
    assert.strictEqual(told.length, 1)
  })

  it("keeps each @ prefix once, in the plugin's namespace, and tells of the others", () => {
    const shortcut = (id: string, prefix: string) => ({
      id,
      prefix,
      label: text(prefix),
      icon: Icon,
      search: () => null as never,
    })
    const { slots, told } = merged([
      plugin("acme", {
        mentions: [
          shortcut("acme.items", "item-"),
          shortcut("items", "thing-"),
          shortcut("acme.bad", "Bad prefix"),
        ],
      }),
      plugin("zeta", { mentions: [shortcut("zeta.items", "item-x-"), shortcut("zeta.z", "z-")] }),
    ])
    assert.deepStrictEqual(
      slots.mentions.map(({ plugin, value }) => `${plugin}:${value.prefix}`),
      ["acme:item-", "zeta:z-"],
    )
    assert.strictEqual(told.length, 3)
  })

  it("keeps the / sources in the plugin's namespace, in the order of the plugins", () => {
    const source = (id: string) => ({
      id,
      trigger: "/" as const,
      label: text(id),
      hint: text(id),
      items: () => null as never,
    })
    const { slots, told } = merged([
      plugin("acme", { composerCompletions: [source("acme.commands"), source("commands")] }),
      plugin("zeta", { composerCompletions: [source("zeta.commands")] }),
    ])
    assert.deepStrictEqual(
      slots.completions.map(({ plugin, value }) => `${plugin}:${value.id}`),
      ["acme:acme.commands", "zeta:zeta.commands"],
    )
    assert.strictEqual(told.length, 1)
  })

  it("keeps the first card of a tool and tells of the second", () => {
    const first = () => null
    const { slots, told } = merged([
      plugin("acme", { toolCards: { Bash: first } }),
      plugin("zeta", { toolCards: { Bash: Card } }),
    ])
    assert.strictEqual(slots.toolCards.get("Bash")?.value.card, first)
    assert.strictEqual(slots.toolCards.get("Bash")?.plugin, "acme")
    assert.strictEqual(told.length, 1)
  })

  it("keeps every overlay, with the plugin it comes from", () => {
    const { slots } = merged([plugin("acme", { overlays: [Card] }), plugin("zeta", {})])
    assert.deepStrictEqual(
      slots.overlays.map(({ plugin }) => plugin),
      ["acme"],
    )
  })

  it("keeps the controls of the bar under the page, in the order of the plugins", () => {
    const { slots } = merged([
      plugin("acme", { footer: [Card] }),
      plugin("beta", {}),
      plugin("zeta", { footer: [Card, Card] }),
    ])
    assert.deepStrictEqual(
      slots.footer.map(({ plugin }) => plugin),
      ["acme", "zeta", "zeta"],
    )
  })

  it("keeps the links of the open sessions menu, in the order of the plugins", () => {
    const link = { label: text("Wall"), icon: Card }
    const { slots } = merged([
      plugin("acme", { openSessionsLinks: [link] }),
      plugin("beta", {}),
      plugin("zeta", { openSessionsLinks: [{ ...link, path: "/wall" }] }),
    ])
    assert.deepStrictEqual(
      slots.openSessionsLinks.map(({ plugin, value }) => [plugin, value.path]),
      [
        ["acme", undefined],
        ["zeta", "/wall"],
      ],
    )
  })

  it("keeps the sessions' sides in the plugin's namespace, in the order of the plugins", () => {
    const side = (id: string) => ({
      id,
      title: text(id),
      icon: Icon,
      openLabel: text("open"),
      closeLabel: text("close"),
      component: Card,
    })
    const { slots, told } = merged([
      plugin("acme", { sessionSides: [side("acme"), side("acme.log"), side("zeta.steal")] }),
      plugin("beta", {}),
      plugin("zeta", { sessionSides: [side("zeta")] }),
    ])
    assert.deepStrictEqual(
      slots.sessionSides.map(({ plugin, value }) => `${plugin}:${value.id}`),
      ["acme:acme", "acme:acme.log", "zeta:zeta"],
    )
    assert.strictEqual(told.length, 1)
  })

  it("keeps the links of actions in the plugin's namespace", () => {
    const link = (id: string) => ({ id, kind: "script", label: text(id), route: () => "/" })
    const { slots, told } = merged([
      plugin("acme", { actionLinks: [link("acme.promote"), link("zeta.steal")] }),
      plugin("zeta", { actionLinks: [link("zeta")] }),
    ])
    assert.deepStrictEqual(
      slots.actionLinks.map(({ plugin, value }) => `${plugin}:${value.id}`),
      ["acme:acme.promote", "zeta:zeta"],
    )
    assert.strictEqual(told.length, 1)
  })

  it("keeps the sidebar's sections and the pages of targets in the plugin's namespace", () => {
    const section = (id: string) => ({ id, label: text(id), entries: Atom.make([]) })
    const pages = (id: string) => ({ id, label: text(id), pages: Atom.make([]) })
    const { slots, told } = merged([
      plugin("acme", {
        navigationSections: [section("acme"), section("work")],
        targetPages: [pages("acme.pages"), pages("zeta.steal")],
      }),
    ])
    assert.deepStrictEqual(
      slots.navigationSections.map(({ value }) => value.id),
      ["acme"],
    )
    assert.deepStrictEqual(
      slots.targetPages.map(({ value }) => value.id),
      ["acme.pages"],
    )
    assert.strictEqual(told.length, 2)
  })

  it("keeps the strips of sessions and the actions of runs in the plugin's namespace", () => {
    const { slots, told } = merged([
      plugin("acme", {
        sessionStrips: [
          { id: "acme.review", component: Card },
          { id: "zeta.steal", component: Card },
        ],
        runActions: [
          { id: "acme", component: Card },
          { id: "other", component: Card },
        ],
      }),
      plugin("zeta", { sessionStrips: [{ id: "zeta", component: Card }] }),
    ])
    assert.deepStrictEqual(
      slots.sessionStrips.map(({ plugin, value }) => `${plugin}:${value.id}`),
      ["acme:acme.review", "zeta:zeta"],
    )
    assert.deepStrictEqual(
      slots.runActions.map(({ plugin, value }) => `${plugin}:${value.id}`),
      ["acme:acme"],
    )
    assert.deepStrictEqual(told, [
      'The plugin acme gives the session strip "zeta.steal", outside its namespace: left out.',
      'The plugin acme gives the run action "other", outside its namespace: left out.',
    ])
  })

  it("keeps each plugin's settings section", () => {
    const { slots } = merged([plugin("acme", { settingsSection: Card }), plugin("zeta", {})])
    assert.deepStrictEqual([...slots.settingsSections.keys()], ["acme"])
  })

  it("keeps what each plugin keeps up in the background, with its plugin", () => {
    const { slots } = merged([plugin("acme", { background: Card }), plugin("zeta", {})])
    assert.deepStrictEqual(
      slots.backgrounds.map(({ plugin }) => plugin),
      ["acme"],
    )
    assert.strictEqual(slots.backgrounds[0]?.value, Card)
  })

  it("always gives the looks of targets and actions, empty without a plugin that gives one", () => {
    const none = merged([]).slots
    assert.strictEqual(none.targetLooks.size, 0)
    assert.strictEqual(none.actionLooks.size, 0)
    const { slots, told } = merged([
      plugin("forge", {
        targetLooks: { "forge.merge_request": { icon: Icon }, "tracker.issue": { icon: Icon } },
        actionLooks: { check: { icon: Icon } },
      }),
      plugin("zeta", { actionLooks: { check: { icon: Icon } } }),
    ])
    assert.deepStrictEqual([...slots.targetLooks.keys()], ["forge.merge_request"])
    assert.strictEqual(slots.actionLooks.get("check")?.plugin, "forge")
    assert.strictEqual(told.length, 2)
  })
})
