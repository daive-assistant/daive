import { Context, type Effect } from "effect"

/**
 * Scrubs secrets out of text a plugin keeps or shows: every value the vault holds (6 characters or
 * more) and the shapes of known tokens (a URL's userinfo, `Authorization:` and `Bearer `, the
 * prefixes of well-known access tokens) become `•••`. It cannot know a secret that was never in
 * the vault, nor an encoded one.
 */
export class Redactor extends Context.Service<
  Redactor,
  { readonly scrub: (text: string) => Effect.Effect<string> }
>()("@daive/sdk/server/Redactor") {}
