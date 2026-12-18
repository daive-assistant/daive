import { plugins as built } from "virtual:daive/plugins"
import type { AnyCatalog } from "@daive/sdk/i18n"
import { pluginsAtom, SlotsContext, type WebPlugin } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { registry } from "../catalogs.ts"
import { activePlugins, inNamespace, type PluginsView, pluginsViewOf } from "./loaded.ts"
import { mergeSlots } from "./slots.ts"

const report = (message: string) => console.error(message)

/**
 * The server may name a plugin's sentence before the list of the plugins arrives: until then, an
 * unknown key renders empty rather than as a key. Once the list is read, each plugin that runs
 * holds its own namespace instead, until its catalogs are registered.
 */
const releaseFirstRead = registry.hold()

/** What the shell knows of the plugins, and whether the server's list of them was read yet. */
export interface Plugins extends PluginsView {
  readonly read: boolean
  /** Listed by the server as failed: their pages say they could not be loaded. */
  readonly failed: ReadonlySet<string>
}

const PluginsContext = createContext<Plugins>({
  loaded: [],
  pending: new Set(),
  broken: new Set(),
  read: false,
  failed: new Set(),
})

/** The plugins whose web side is loaded, those still loading, and those that failed. */
export const usePlugins = (): Plugins => useContext(PluginsContext)

/** Registers the catalogs of the plugin `id` that are in its namespace; returns what removes them. */
const registerCatalogs = (id: string, catalogs: ReadonlyArray<AnyCatalog>): (() => void) => {
  const removers = catalogs.flatMap((catalog) => {
    if (inNamespace(id, catalog.namespace)) return [registry.register(catalog)]
    report(`The plugin ${id} declares the catalog ${catalog.namespace}, outside its namespace.`)
    return []
  })
  return () => {
    for (const remove of removers) remove()
  }
}

/**
 * The web side of the plugin `id`, after its catalogs are registered (`register`), so that its
 * first render finds its sentences; `undefined` when it has none. Fails when a part cannot be
 * loaded, or when the server says it has a web side this interface was built without.
 */
const loadPlugin = async (
  id: string,
  hasWeb: boolean,
  register: (catalogs: ReadonlyArray<AnyCatalog>) => void,
): Promise<WebPlugin | undefined> => {
  const parts = built.get(id)
  const messages = parts?.messages === undefined ? undefined : await parts.messages()
  register(messages?.default ?? [])
  if (!hasWeb) return undefined
  if (parts?.web === undefined) {
    throw new Error(
      `it runs on the server, but this interface was built without its web side: build the interface again`,
    )
  }
  const side = (await parts.web()).default
  if (side === undefined) throw new Error("its web entry has no default export")
  // Its handle's id, as `definePlugin` was given it: one written for another plugin is not its.
  if (side.id !== id) {
    throw new Error(`its web side is declared for ${String(side.id)}; its manifest says ${id}`)
  }
  return side
}

/**
 * Loads what the plugins that run bring to the web: their catalogs, then their web side (from
 * `virtual:daive/plugins`), and gives them to everything inside: what the router needs of them
 * (`usePlugins`), and their contributions merged (`useSlots`). Only a plugin the server says is
 * `active` is loaded; one that stops running is taken out, its catalogs with it.
 */
export const PluginsProvider = ({ children }: { readonly children: ReactNode }) => {
  const result = useAtomValue(pluginsAtom)
  const active = useMemo(
    () => (AsyncResult.isSuccess(result) ? activePlugins(result.value) : []),
    [result],
  )
  const failed = useMemo<ReadonlySet<string>>(
    () =>
      new Set(
        AsyncResult.isSuccess(result)
          ? result.value
              .filter(({ state }) => state === "failed")
              .map(({ manifest }) => manifest.id)
          : [],
      ),
    [result],
  )
  const [webs, setWebs] = useState<ReadonlyMap<string, WebPlugin>>(new Map())
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set())
  /** Each plugin being loaded or loaded, with what takes it out again. */
  const started = useRef(new Map<string, () => void>())

  const wanted = active.map(({ manifest, web }) => `${manifest.id}:${web}`).join(",")
  useEffect(() => {
    const current = started.current
    const ids = new Map(
      wanted === ""
        ? []
        : wanted.split(",").map((one) => {
            const [id = "", web] = one.split(":")
            return [id, web === "true"] as const
          }),
    )
    for (const [id, stop] of current) {
      if (ids.has(id)) continue
      stop()
      current.delete(id)
    }
    for (const [id, hasWeb] of ids) {
      if (current.has(id)) continue
      // Its keys render empty instead of being reported until its catalogs are in.
      const release = registry.hold(id)
      let stopped = false
      let unregister = () => {}
      current.set(id, () => {
        stopped = true
        release()
        unregister()
        setWebs((before) => {
          const after = new Map(before)
          after.delete(id)
          return after
        })
        setBroken((before) => {
          const after = new Set(before)
          after.delete(id)
          return after
        })
      })
      loadPlugin(id, hasWeb, (catalogs) => {
        if (stopped) return
        unregister = registerCatalogs(id, catalogs)
        release()
      }).then(
        (side) => {
          if (stopped || side === undefined) return
          setWebs((before) => new Map(before).set(id, side))
        },
        (error: unknown) => {
          // Its sentences never come: the keys it holds are reported again, not left blank.
          release()
          report(`The plugin ${id} could not be loaded: ${String(error)}`)
          if (!stopped) setBroken((before) => new Set(before).add(id))
        },
      )
    }
  }, [wanted])

  useEffect(
    () => () => {
      for (const stop of started.current.values()) stop()
      started.current.clear()
    },
    [],
  )

  const read = !AsyncResult.isInitial(result)
  // Each plugin that runs now holds its own keys: the first hold, on every key, can go.
  useEffect(() => {
    if (read) releaseFirstRead()
  }, [read])
  const view = useMemo(
    () => ({ ...pluginsViewOf(active, webs, broken), read, failed }),
    [active, webs, broken, read, failed],
  )
  const slots = useMemo(
    () => ({ ...mergeSlots(view.loaded, report), loading: !read || view.pending.size > 0 }),
    [view, read],
  )
  return (
    <PluginsContext value={view}>
      <SlotsContext value={slots}>{children}</SlotsContext>
    </PluginsContext>
  )
}
