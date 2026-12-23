/**
 * Where a GitHub server answers, from its address. github.com and a `ghe.com` one answer on a host
 * of their own, `api.<host>`; any other server is a GitHub Enterprise Server, under `/api`. Pure.
 */

const trimmed = (url: string): string => url.replace(/\/+$/, "")

/** The hosts GitHub runs itself, whose API is on `api.<host>`. */
const isHosted = (host: string): boolean => host === "github.com" || host.endsWith(".ghe.com")

/** The host of a server's address, without the `www.` github.com also answers on. */
const hostOf = (url: string): string => new URL(url).host.replace(/^www\.(?=github\.com$)/, "")

/** The root of the REST API: `https://api.github.com`, or `https://git.acme.com/api/v3`. */
export const restRootOf = (url: string): string =>
  isHosted(hostOf(url)) ? `https://api.${hostOf(url)}` : `${trimmed(url)}/api/v3`

/** The address of the GraphQL API: `https://api.github.com/graphql`, or `…/api/graphql`. */
export const graphqlUrlOf = (url: string): string =>
  isHosted(hostOf(url)) ? `https://api.${hostOf(url)}/graphql` : `${trimmed(url)}/api/graphql`
