import { newDraftId } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Dialog,
  Field,
  Input,
  PromptBlock,
  RadioGroup,
  Select,
  Textarea,
} from "@daive/sdk/ui"
import { causeTextOf, hrefOf, navigate, pluginRoute } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Hourglass, Sparkles } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { SkillsMessages } from "../../messages.ts"
import { AUTHOR_PROMPT_DEFAULT, commandOfPrompt, renderAuthorPrompt } from "../../shared/author.ts"
import type { SkillIndexState } from "../../shared/skill.ts"
import { authorPromptAtom, createSkillDraftAtom, PLUGIN_ID } from "../data/atoms.ts"
import { type AuthorPlace, authorPlaceOf, commandFound, nameProblemOf } from "../model/author.ts"
import { editorPath } from "../model/list.ts"

/**
 * "Create with Claude": a name and what it should do; the place deduced from the
 * page, changed on demand; the exact first message, then a draft whose editor docks the session
 * where Claude writes it.
 */
export const AuthorDialog = ({
  state,
  workspace,
  onClose,
}: {
  readonly state: SkillIndexState
  /** The workspace the page shows, if any: the place it starts with. */
  readonly workspace: string | null
  readonly onClose: () => void
}) => {
  const t = useT(SkillsMessages)
  const template = useAtomValue(authorPromptAtom)
  const refreshTemplate = useAtomRefresh(authorPromptAtom)
  useEffect(() => refreshTemplate(), [refreshTemplate])
  const prompt = AsyncResult.isSuccess(template) ? template.value.prompt : AUTHOR_PROMPT_DEFAULT
  const create = useAtomSet(createSkillDraftAtom, { mode: "promiseExit" })

  const workspaces = state.places.flatMap((one) =>
    one.place._tag === "Workspace"
      ? [{ id: one.place.workspace, name: one.placeName ?? one.place.workspace }]
      : [],
  )
  const [place, setPlace] = useState<AuthorPlace>(() =>
    authorPlaceOf(workspaces.some((one) => one.id === workspace) ? workspace : null),
  )
  // One draft, however often I ask again after a failure.
  const [id] = useState(() => newDraftId(Date.now(), Math.random()))
  const [choosing, setChoosing] = useState(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [shown, setShown] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)

  const problem = nameProblemOf(state.skills, place, name)
  const missingName = name.trim() === ""
  const missingDescription = description.trim() === ""
  const message = renderAuthorPrompt(prompt, name, description)
  const command = commandOfPrompt(message)
  const missing = command !== null && !commandFound(state.skills, command)
  const workspaceName = (id: string) => workspaces.find((one) => one.id === id)?.name ?? id

  const submit = async () => {
    setShown(true)
    if (missingName || missingDescription || problem !== null) return
    setPending(true)
    setFailure(null)
    // A draft made at once, its author started on the prompt: the editor follows what it writes.
    const exit = await create({
      payload: {
        id,
        place,
        start: null,
        draft: null,
        author: { name: name.trim(), description },
      },
    })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      onClose()
      navigate(pluginRoute(PLUGIN_ID, `/d/${exit.value.id}?claude=1`))
      return
    }
    setFailure(<TextView text={causeTextOf(exit.cause)} />)
  }

  const nameError =
    problem === "bad"
      ? t("refused.badName")
      : problem === "taken"
        ? t("refused.nameTaken")
        : shown && missingName
          ? t("refused.badName")
          : undefined

  return (
    <Dialog
      open
      onOpenChange={(next) => (next ? undefined : onClose())}
      size="md"
      dirty={name !== "" || description !== ""}
      tile={<Sparkles aria-hidden className="size-5 text-accent" />}
      title={t("author.title")}
      footerStatus={
        failure === null ? null : (
          <span className="text-small text-danger" role="alert">
            {failure}
          </span>
        )
      }
      footer={
        <Button variant="primary" icon={Sparkles} pending={pending} onClick={() => void submit()}>
          {t("author.send")}
        </Button>
      }
    >
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field
          label={t("author.name")}
          help={t("author.nameHelp")}
          required
          error={nameError}
          labelAside={
            problem === "taken" ? (
              <a
                className="text-small text-accent hover:underline"
                href={hrefOf(pluginRoute(PLUGIN_ID, editorPath({ place, folder: name.trim() })))}
                onClick={onClose}
              >
                {t("author.edit")}
              </a>
            ) : undefined
          }
        >
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              className="font-mono"
              value={name}
              maxLength={64}
              placeholder="standup-notes"
              autoComplete="off"
              spellCheck={false}
              invalid={nameError !== undefined}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
        <Field
          label={t("author.description")}
          required
          error={shown && missingDescription ? t("refused.noDescription") : undefined}
        >
          {(ids) => (
            <Textarea
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={description}
              autosize={{ minRows: 4, maxRows: 12 }}
              placeholder={t("author.descriptionPlaceholder")}
              invalid={shown && missingDescription}
              onChange={(event) => setDescription(event.target.value)}
            />
          )}
        </Field>
        <div className="flex flex-col gap-2">
          <p className="flex flex-wrap items-center gap-2 text-small text-secondary">
            <span data-testid="author-place">
              {place._tag === "Mine"
                ? t("author.mine")
                : t("author.inWorkspace", { workspace: workspaceName(place.workspace) })}
            </span>
            {choosing ? null : (
              <Button variant="link" size="sm" onClick={() => setChoosing(true)}>
                {t("author.change")}
              </Button>
            )}
          </p>
          {choosing ? (
            <div className="flex flex-col gap-2">
              <RadioGroup
                aria-label={t("author.where")}
                value={place._tag === "Mine" ? "mine" : "workspace"}
                options={[
                  { value: "mine", label: t("author.mine") },
                  {
                    value: "workspace",
                    label: t("author.workspace"),
                    ...(workspaces.length === 0 ? { disabledReason: t("author.noWorkspace") } : {}),
                  },
                ]}
                onChange={(value) => {
                  const first = workspaces[0]
                  if (value === "mine") setPlace({ _tag: "Mine" })
                  else if (place._tag !== "Workspace" && first !== undefined)
                    setPlace({ _tag: "Workspace", workspace: first.id })
                }}
              />
              {place._tag === "Workspace" ? (
                <Select
                  aria-label={t("author.workspace")}
                  value={place.workspace}
                  options={workspaces.map((one) => ({ value: one.id, label: one.name }))}
                  onChange={(value) => setPlace({ _tag: "Workspace", workspace: value })}
                />
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-small font-medium text-primary">{t("author.message")}</span>
          <div
            className="rounded-md border border-default bg-sunken px-3 py-2"
            data-testid="author-message"
          >
            <PromptBlock source={message} placeholders={[]} />
          </div>
        </div>
        {missing && command !== null ? (
          <Banner
            tone="waiting"
            icon={Hourglass}
            actions={
              <Button
                variant="link"
                size="sm"
                href={hrefOf(`/settings/plugins/${PLUGIN_ID}`)}
                onClick={onClose}
              >
                {t("author.changeMessage")}
              </Button>
            }
          >
            {t("author.missing", { command })}
          </Banner>
        ) : null}
      </form>
    </Dialog>
  )
}
