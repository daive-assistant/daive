import { Catalog } from "@daive/sdk/server"
import { Context, Effect, Layer, Option, Stream } from "effect"
import { type MyScript, myScriptOf } from "../../shared/myScript.ts"
import { Approvals } from "./Approvals.ts"
import { checkedScripts, functionsNow } from "./declaredWrites.ts"
import { Scripts } from "./Scripts.ts"
import { isScriptApproved } from "./variables.ts"

/**
 * My scripts, for the plugins that depend on Scripts: the one service it gives out. It reads and
 * nothing else: it neither starts a script, nor approves one, nor writes in its folder, nor says
 * where that folder is. A plugin launches a script as any action (`script:<name>`), so that every
 * start goes through the core's launcher and the guards of the `script` kind.
 */
export class MyScripts extends Context.Service<
  MyScripts,
  {
    /** Every script, by name, as it is now. */
    readonly list: Effect.Effect<ReadonlyArray<MyScript>>
    /**
     * Every script, at once, then whenever what is told of one changes: its folder, my approval of
     * it, the functions its writes name.
     */
    readonly changes: Stream.Stream<ReadonlyArray<MyScript>>
  }
>()("@daive/plugin-scripts/MyScripts") {
  static readonly layer = Layer.effect(
    MyScripts,
    Effect.gen(function* () {
      const scripts = yield* Scripts
      const catalog = yield* Catalog
      const approvals = yield* Approvals
      const changes = checkedScripts(scripts, catalog, approvals.changes).pipe(
        Stream.mapEffect((all) =>
          Effect.flatMap(functionsNow(catalog), (functions) =>
            Effect.forEach(all, (script) =>
              Effect.map(isScriptApproved(approvals, catalog, script), (approved) =>
                myScriptOf(script, functions, approved),
              ),
            ),
          ),
        ),
        Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      )
      return MyScripts.of({
        list: Effect.map(
          Stream.runHead(changes),
          Option.getOrElse((): ReadonlyArray<MyScript> => []),
        ),
        changes,
      })
    }),
  )
}
