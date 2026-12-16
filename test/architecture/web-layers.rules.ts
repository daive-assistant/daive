/**
 * The layers inside the core's web (`packages/core/src/web`): the folder is the shell; each
 * `features/<x>/` has `model/` (pure, no React, no atom), `data/` (atoms), `components/` and
 * `pages/`, and shows itself to the others by its `index.ts`.
 *
 * - A layer imports its own layer and the ones below it: model, data, components, pages.
 * - A feature imports another feature through that feature's `index.ts` only, and never the shell.
 * - The shell imports a feature through its `index.ts` and its registries (`routes.ts`, `nav.ts`,
 *   `palette.ts`, `shortcuts.ts`) and its catalog (`messages.ts`), nothing deeper.
 * - Plugin code is loaded from the build's `virtual:daive/plugins`, in `plugins/` and nowhere
 *   else; no file is loaded by a pattern (`import.meta.glob`), which would name a folder of the
 *   repository.
 *
 * The shell and `plugins/` hold a file to judge (`idle.ts`): moved, they fail. For now there is no
 * page of the core's own while the sessions feature has its model, data and components only: the
 * `pages/` row says so (`PAGES_ABSENT`), and fails the day a page comes, so that the layer is
 * judged from its first file.
 */

import type { Judged } from "./idle.ts"
import { importsOf, resolveRelative, type Source } from "./scan.ts"

export const SRC = "packages/core/src/web"
export const FEATURES = `${SRC}/features`

/** Why the pages of the features judge nothing yet: the mark goes with the first page. */
export const PAGES_ABSENT = "the sessions feature has no page yet: its pages come after its leaves"

/** The rows of `features/` said absent: a layer's name, or `files` for a feature's own files. */
export type Absent = Readonly<Partial<Record<Layer | "files", string>>>

/** Where plugin code is loaded, and nowhere else. */
export const PLUGIN_LOADER = `${SRC}/plugins`
/** The module plugin code is loaded from: written by the web build for the project's plugins. */
const PLUGINS_MODULE = "virtual:daive/plugins"

export type Layer = "model" | "data" | "components" | "pages"

type Place =
  | { readonly kind: "feature"; readonly feature: string; readonly layer: Layer }
  | { readonly kind: "feature-file"; readonly feature: string; readonly file: string }
  | { readonly kind: "shell" }

const LAYERS: ReadonlyArray<Layer> = ["model", "data", "components", "pages"]

/** What each layer may import of its own feature. */
const BELOW: Readonly<Record<Layer, ReadonlyArray<Layer>>> = {
  model: ["model"],
  data: ["model", "data"],
  components: ["model", "data", "components"],
  pages: ["model", "data", "components", "pages"],
}

/** The files at the root of a feature the shell may import. */
const REGISTRIES = ["index.ts", "routes.ts", "nav.ts", "palette.ts", "shortcuts.ts", "messages.ts"]

/** What a pure model must not reach. */
const IMPURE =
  /^(?:react(?:\/.+)?|react-dom(?:\/.+)?|@effect\/atom-react|effect\/reactivity|lucide-react|@daive\/sdk\/(?:ui(?:\/.+)?|web|i18n\/react))$/

export const placeOf = (path: string): Place => {
  if (path.startsWith(`${FEATURES}/`)) {
    const [feature = "", second = "", ...rest] = path.slice(FEATURES.length + 1).split("/")
    if ((LAYERS as ReadonlyArray<string>).includes(second) && rest.length > 0) {
      return { kind: "feature", feature, layer: second as Layer }
    }
    return { kind: "feature-file", feature, file: [second, ...rest].join("/") }
  }
  return { kind: "shell" }
}

export interface LayerViolation {
  readonly path: string
  readonly line: number
  readonly message: string
}

/** The folder of the `model/` a path belongs to (with its trailing slash), if it is in one. */
const modelFolderOf = (path: string): string | undefined => {
  const at = path.lastIndexOf("/model/")
  return at === -1 ? undefined : path.slice(0, at + "/model/".length)
}

/** What the sources of the web break of the layering rules. */
export const layerViolations = (sources: ReadonlyArray<Source>): ReadonlyArray<LayerViolation> =>
  sources.flatMap((source) => {
    const { path } = source
    const found: LayerViolation[] = []
    const fail = (line: number, message: string) => found.push({ path, line, message })
    const place = placeOf(path)
    const modelFolder = modelFolderOf(path)
    const pure = modelFolder !== undefined

    if (pure && /\.tsx$/.test(path)) fail(1, "a model is pure: no JSX, so no .tsx file")

    for (const ref of importsOf(source.text)) {
      const { specifier } = ref

      if (ref.kind === "glob") {
        fail(
          ref.line,
          `no file is loaded by a pattern (${specifier}): plugin code comes from ${PLUGINS_MODULE}, in plugins/`,
        )
        continue
      }

      if (specifier === PLUGINS_MODULE && !path.startsWith(`${PLUGIN_LOADER}/`)) {
        fail(ref.line, `plugin code is loaded from ${PLUGINS_MODULE} in ${PLUGIN_LOADER}/ only`)
        continue
      }

      if (!specifier.startsWith(".")) {
        if (pure && IMPURE.test(specifier)) fail(ref.line, `a model is pure: ${specifier}`)
        continue
      }

      const target = resolveRelative(path, specifier)
      if (!target.startsWith(`${SRC}/`)) continue // elsewhere in the package: the import rules judge it
      const to = placeOf(target)

      if (pure) {
        const ownMessages =
          place.kind === "feature" && target === `${FEATURES}/${place.feature}/messages.ts`
        if (!target.startsWith(modelFolder) && !ownMessages) {
          fail(ref.line, `a model imports its own model only: ${specifier}`)
        }
        continue
      }

      if (place.kind === "feature" || place.kind === "feature-file") {
        if (to.kind === "shell") fail(ref.line, `a feature does not import the shell: ${specifier}`)
        else if (to.feature !== place.feature) {
          if (to.kind === "feature" || to.file !== "index.ts") {
            fail(
              ref.line,
              `feature ${to.feature} is reached through features/${to.feature}/index.ts: ${specifier}`,
            )
          }
        } else if (place.kind === "feature") {
          if (to.kind === "feature") {
            if (!BELOW[place.layer].includes(to.layer)) {
              fail(
                ref.line,
                `${place.layer}/ may not import ${to.layer}/ of its feature: ${specifier}`,
              )
            }
          } else if (to.file !== "messages.ts") {
            fail(
              ref.line,
              `${place.layer}/ imports its feature's messages.ts, not ${to.file}: ${specifier}`,
            )
          }
        }
      } else if (to.kind === "feature" || to.kind === "feature-file") {
        const file = to.kind === "feature" ? undefined : to.file
        if (file === undefined || !REGISTRIES.includes(file)) {
          fail(
            ref.line,
            `the shell reaches a feature through its index.ts and registries: ${specifier}`,
          )
        }
      }
    }
    return found
  })

/**
 * What the rules judged of the sources (`idle.ts`): each layer of the features, the shell, and
 * where plugin code is loaded.
 */
export const webLayersJudged = (
  sources: ReadonlyArray<Source>,
  absent: Absent = { pages: PAGES_ABSENT },
): ReadonlyArray<Judged> => {
  const places = sources.map((source) => ({ path: source.path, place: placeOf(source.path) }))
  const rule = (what: string) => `the layers of the web, ${what}`
  const mark = (key: Layer | "files") => (absent[key] === undefined ? {} : { absent: absent[key] })
  return [
    ...LAYERS.map((layer) => ({
      rule: rule(`${layer}/ of a feature (${FEATURES}/*/${layer})`),
      count: places.filter(({ place }) => place.kind === "feature" && place.layer === layer).length,
      ...mark(layer),
    })),
    {
      rule: rule(`a feature's own files (${FEATURES}/*/index.ts and its registries)`),
      count: places.filter(({ place }) => place.kind === "feature-file").length,
      ...mark("files"),
    },
    {
      rule: rule(`the shell (${SRC})`),
      count: places.filter(({ place }) => place.kind === "shell").length,
    },
    {
      rule: rule(`where plugin code is loaded (${PLUGIN_LOADER})`),
      count: places.filter(({ path }) => path.startsWith(`${PLUGIN_LOADER}/`)).length,
    },
  ]
}
