import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Dialog, Field, Input, Select, Textarea, toast } from "@daive/sdk/ui"
import { causeTextOf, hrefOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { type KeyboardEvent, useState } from "react"
import { LinearMessages } from "../../messages.ts"
import { type Issue, issueRoute } from "../../shared/index.ts"
import { commentAtom, createAtom } from "../data/linear.ts"
import { tellRefused } from "./useIssueWrites.tsx"

/** `Mod+Enter` in a field sends the dialog. */
const sendsOn = (send: () => void) => (event: KeyboardEvent) => {
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
    event.preventDefault()
    send()
  }
}

/**
 * `m`: my comment on an issue, sent to Linear as I wrote it (only Claude's text is made inert).
 * `Mod+Enter` sends it.
 */
export const CommentDialog = ({
  issue,
  onClose,
}: {
  readonly issue: Issue
  readonly onClose: () => void
}) => {
  const t = useT(LinearMessages)
  const comment = useAtomSet(commentAtom, { mode: "promiseExit" })
  const [body, setBody] = useState("")
  const [sending, setSending] = useState(false)
  const send = () => {
    if (sending || body.trim() === "") return
    setSending(true)
    void comment({ payload: { id: issue.id, body } }).then((exit) => {
      setSending(false)
      if (Exit.isFailure(exit)) {
        tellRefused(causeTextOf(exit.cause))
        return
      }
      toast({
        tone: "success",
        title: <TextView text={LinearMessages.text("comment.sent", { key: issue.key })} />,
      })
      onClose()
    })
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t("comment.title", { key: issue.key })}
      description={issue.title}
      dirty={body.trim() !== ""}
      footerStatus={<span className="text-small text-tertiary">{t("comment.leaves")}</span>}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button onClick={send} disabled={body.trim() === ""} pending={sending}>
            {t("comment.send")}
          </Button>
        </>
      }
    >
      <Textarea
        aria-label={t("comment.placeholder")}
        placeholder={t("comment.placeholder")}
        autosize={{ minRows: 4, maxRows: 14 }}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={sendsOn(send)}
      />
    </Dialog>
  )
}

/**
 * `Shift+C`: a new issue, in one of the teams Daive copies (the focused issue's first), maybe the
 * sub-issue of another. `Mod+Enter` creates it; its page opens from the toast.
 */
export const NewIssueDialog = ({
  teams,
  team: first,
  parent: firstParent,
  onClose,
}: {
  readonly teams: ReadonlyArray<{ readonly key: string; readonly name: string }>
  readonly team: string | null
  readonly parent: string | null
  readonly onClose: () => void
}) => {
  const t = useT(LinearMessages)
  const create = useAtomSet(createAtom, { mode: "promiseExit" })
  const [team, setTeam] = useState<string | null>(first ?? teams[0]?.key ?? null)
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [parent, setParent] = useState(firstParent ?? "")
  const [sending, setSending] = useState(false)
  const ready = team !== null && title.trim() !== ""
  const send = () => {
    if (sending || !ready) return
    setSending(true)
    void create({
      payload: {
        team,
        title,
        description,
        parent: parent.trim() === "" ? null : parent.trim(),
      },
    }).then((exit) => {
      setSending(false)
      if (Exit.isFailure(exit)) {
        tellRefused(causeTextOf(exit.cause))
        return
      }
      toast({
        tone: "success",
        title: <TextView text={LinearMessages.text("create.done", { key: exit.value.key })} />,
        href: hrefOf(issueRoute(exit.value.key)),
      })
      onClose()
    })
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t("create.title")}
      dirty={title.trim() !== "" || description.trim() !== ""}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button onClick={send} disabled={!ready} pending={sending}>
            {t("create.send")}
          </Button>
        </>
      }
    >
      {teams.length === 0 ? (
        <p className="text-small text-secondary">{t("create.noTeam")}</p>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label={t("create.team")}>
            {(ids) => (
              <Select
                id={ids.id}
                value={team}
                onChange={setTeam}
                options={teams.map((one) => ({
                  value: one.key,
                  label: `${one.key} · ${one.name}`,
                }))}
              />
            )}
          </Field>
          <Field label={t("create.titleField")} required>
            {(ids) => (
              <Input
                id={ids.id}
                placeholder={t("create.titlePlaceholder")}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                onKeyDown={sendsOn(send)}
              />
            )}
          </Field>
          <Field label={t("create.description")}>
            {(ids) => (
              <Textarea
                id={ids.id}
                autosize={{ minRows: 4, maxRows: 14 }}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                onKeyDown={sendsOn(send)}
              />
            )}
          </Field>
          <Field label={t("create.parent")}>
            {(ids) => (
              <Input
                id={ids.id}
                placeholder={t("create.parentPlaceholder")}
                value={parent}
                onChange={(event) => setParent(event.target.value)}
                onKeyDown={sendsOn(send)}
              />
            )}
          </Field>
        </div>
      )}
    </Dialog>
  )
}
