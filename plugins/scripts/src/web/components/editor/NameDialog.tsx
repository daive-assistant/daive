import type { Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Dialog, Field, Input } from "@daive/sdk/ui"
import { CircleCheck, CircleX, Save } from "lucide-react"
import { useRef, useState } from "react"
import { ScriptMessages } from "../../../messages.ts"
import { isScriptName } from "../../../shared/script.ts"
import { slugOf } from "../../model/draft.ts"
import type { Naming } from "../../model/editor.ts"

/**
 * The first save of a new script: its title, its name (its folder's, suggested from the title
 * until I write my own, checked as I type against the scripts I have), and its description when
 * it has none yet.
 */
export const NameDialog = ({
  initial,
  taken,
  onClose,
  onSubmit,
}: {
  readonly initial: { readonly title: string; readonly description: string }
  readonly taken: ReadonlySet<string>
  readonly onClose: () => void
  /** Saves under `naming`; answers why it could not, or `null` once saved. */
  readonly onSubmit: (naming: Naming) => Promise<Text | null>
}) => {
  const t = useT(ScriptMessages)
  const [title, setTitle] = useState(initial.title)
  const [description, setDescription] = useState(initial.description)
  const [own, setOwn] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<Text | null>(null)
  const askDescription = useRef(initial.description.trim() === "").current
  const nameRef = useRef<HTMLInputElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const name = own ?? slugOf(title)
  const invalid = name !== "" && !isScriptName(name)
  const isTaken = taken.has(name)
  const canSave = name !== "" && !invalid && !isTaken && description.trim() !== ""

  const submit = async () => {
    if (!canSave || pending) return
    setPending(true)
    const error = await onSubmit({ name, title: title.trim(), description: description.trim() })
    setPending(false)
    setFailure(error)
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      size="md"
      title={t("name.title")}
      description={t("name.description")}
      initialFocus={initial.title.trim() === "" ? titleRef : nameRef}
      footerStatus={
        failure === null ? undefined : (
          <span className="text-small text-danger">
            <TextView text={failure} />
          </span>
        )
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("name.cancel")}
          </Button>
          <Button
            variant="primary"
            icon={Save}
            pending={pending}
            disabled={!canSave}
            shortcut="Mod+Enter"
            onClick={() => void submit()}
          >
            {t("name.save")}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field label={t("editor.titleLabel")} help={t("editor.titleHelp")}>
          {(ids) => (
            <Input
              ref={titleRef}
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          )}
        </Field>
        <Field
          label={t("editor.name")}
          required
          help={
            name === "" || invalid || isTaken
              ? t("editor.nameHelp")
              : own === null
                ? `${t("name.suggested")} · ${t("name.ok")}`
                : t("name.ok")
          }
          error={invalid ? t("name.invalid") : isTaken ? t("name.taken", { name }) : undefined}
        >
          {(ids) => (
            <div
              data-invalid={ids.invalid ? "" : undefined}
              className="flex h-9 items-center overflow-hidden rounded-lg border border-field-line bg-field font-mono text-body transition-[border-color,box-shadow] duration-fast focus-within:border-focus focus-within:ring-4 focus-within:ring-focus/15 data-invalid:border-danger-line"
            >
              <span className="flex h-full items-center border-r border-subtle bg-sunken/60 px-2.5 text-tertiary select-none">
                scripts/
              </span>
              <input
                ref={nameRef}
                id={ids.id}
                aria-describedby={ids.describedBy}
                aria-invalid={ids.invalid ? true : undefined}
                className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-primary outline-hidden placeholder:text-disabled"
                value={name}
                placeholder="ready-for-review"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setOwn(event.target.value.replace(/\s/g, "-"))}
              />
              {name === "" ? null : invalid || isTaken ? (
                <CircleX aria-hidden className="mr-2.5 size-4 shrink-0 text-danger" />
              ) : (
                <CircleCheck aria-hidden className="mr-2.5 size-4 shrink-0 text-success" />
              )}
            </div>
          )}
        </Field>
        {askDescription ? (
          <Field label={t("editor.descriptionLabel")} help={t("editor.descriptionHelp")} required>
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            )}
          </Field>
        ) : null}
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}
