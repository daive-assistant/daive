import { Chip } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { MessagesSquare } from "lucide-react"
import { sessionsAtom } from "../data/sessions.ts"

/** A session as a chip: its name, a link to its page (the host's `SessionLink`). */
export const SessionLink = ({ session }: { readonly session: string }) => {
  const sessions = useAtomValue(sessionsAtom)
  const found = AsyncResult.isSuccess(sessions)
    ? sessions.value.find(({ id }) => id === session)
    : undefined
  return (
    <Chip icon={MessagesSquare} href={hrefOf(`/sessions/${session}`)}>
      {found?.title ?? session}
    </Chip>
  )
}
