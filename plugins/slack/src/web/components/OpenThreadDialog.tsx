import type { Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Dialog, Field, Input } from "@daive/sdk/ui"
import { causeTextOf, navigate } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { type FormEvent, useId, useState } from "react"
import { SlackMessages } from "../../messages.ts"
import { threadRoute } from "../../shared/index.ts"
import { openThreadAtom } from "../data/slack.ts"

/** `p`: the link of a message I paste, whose thread opens; why it does not is said under it. */
export const OpenThreadDialog = ({
  onClose,
  returnFocus,
}: {
  readonly onClose: () => void
  readonly returnFocus: () => void
}) => {
  const t = useT(SlackMessages)
  const send = useAtomSet(openThreadAtom, { mode: "promiseExit" })
  const [link, setLink] = useState("")
  const [refusal, setRefusal] = useState<Text | null>(null)
  const [opening, setOpening] = useState(false)
  const form = useId()
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (opening || link.trim() === "") return
    setOpening(true)
    const exit = await send({ payload: { link } })
    setOpening(false)
    if (Exit.isFailure(exit)) return setRefusal(causeTextOf(exit.cause))
    onClose()
    navigate(threadRoute(exit.value))
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      returnFocus={returnFocus}
      title={t("open.title")}
      description={t("open.help")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("open.cancel")}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form={form}
            disabled={link.trim() === ""}
            pending={opening}
          >
            {t("open.submit")}
          </Button>
        </>
      }
    >
      <form id={form} onSubmit={submit} noValidate>
        <Field
          label={t("open.link")}
          error={refusal === null ? undefined : <TextView text={refusal} />}
        >
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              value={link}
              placeholder={t("open.placeholder")}
              spellCheck={false}
              onChange={(event) => {
                setLink(event.target.value)
                setRefusal(null)
              }}
            />
          )}
        </Field>
      </form>
    </Dialog>
  )
}
