/**
 * Where the compiler's process and the library of the templates are, found from the URL of the file
 * that asks (`src/server/application/*.ts`), under that file's own extension: `.ts` in a checkout,
 * where Node strips the types, `.js` in a package, where the build mirrors `src` into `dist`. The
 * server imports neither: Node runs the one, the bundler takes the other.
 */
export const toolchainUrlsOf = (
  askerUrl: string,
): { readonly compiler: string; readonly library: string } => {
  const source = /\.[cm]?ts$/.test(new URL(askerUrl).pathname)
  const urlOf = (path: string) => new URL(`../../${path}`, askerUrl).href
  return {
    compiler: urlOf(`runtime/compile${source ? ".ts" : ".js"}`),
    library: urlOf(`web/library/index${source ? ".tsx" : ".js"}`),
  }
}
