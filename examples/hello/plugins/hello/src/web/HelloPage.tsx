import { TextView } from "@daive/sdk/i18n/react"
import { Banner, Button, Card } from "@daive/sdk/ui"
import { causeTextOf, pluginClient } from "@daive/sdk/web"
import { useAtom } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import type { ReactNode } from "react"
import { HelloMessages } from "../messages.ts"
import { HelloRpcs } from "../shared/rpcs.ts"

/** The client of the plugin's RPCs, on its own socket. */
const HelloClient = pluginClient("hello", HelloRpcs)

const greetAtom = HelloClient.mutation("Greet")

/**
 * The plugin's one page: a button that asks the server for a greeting, and its answer, or why
 * there is none.
 */
export const HelloPage = (): ReactNode => {
  const [result, greet] = useAtom(greetAtom)
  return (
    <Card className="flex flex-col items-start gap-3">
      <p>
        <TextView text={HelloMessages.text("intro")} />
      </p>
      <Button pending={result.waiting} onClick={() => greet({ payload: { name: "world" } })}>
        <TextView text={HelloMessages.text("greet")} />
      </Button>
      {AsyncResult.isSuccess(result) ? (
        <p role="status">
          <TextView text={result.value.text} />
        </p>
      ) : null}
      {AsyncResult.isFailure(result) ? (
        <Banner tone="danger" variant="inline">
          <TextView text={causeTextOf(result.cause)} />
        </Banner>
      ) : null}
    </Card>
  )
}
