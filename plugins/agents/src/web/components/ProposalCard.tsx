import { buttonLookOf, issueText, newDraftId, type Text } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, Disclosure, KindIcon, PromptBlock, StatusBadge } from "@daive/sdk/ui"
import {
  catalogAtom,
  failureTextOf,
  hrefOf,
  navigate,
  subjectLookOf,
  type ToolCardProps,
  useActionLooks,
  useHost,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Check, SquarePen } from "lucide-react"
import { useRef, useState } from "react"
import { AgentMessages } from "../../messages.ts"
import { AgentDocument } from "../../shared/document.ts"
import { agentIssues, environmentIssues } from "../../shared/issues.ts"
import {
  agentDraftAtom,
  agentsAtom,
  createAgentDraftAtom,
  draftKey,
  saveAgentAtom,
  savedAgentAtom,
} from "../data/atoms.ts"
import { changedSections, draftOfSaved, sameDocument } from "../model/editor.ts"
import { AGENT_KIND } from "../model/list.ts"
import { draftRoute, editorRoute } from "../routes.ts"
import { useTaglines, useWhereWords } from "./editor/Aside.tsx"
import { PlaceholderChip } from "./editor/parts.tsx"
import { SECTION_TITLES } from "./editor/words.ts"
import { useKindIcon, useKindLabel } from "./labels.ts"

/** What `propose_agent` is called with, as the author's tool declares it. */
const Proposal = Schema.Struct({
  previous: Schema.NullOr(Schema.String),
  document: AgentDocument,
  why: Schema.String,
})

const decodeProposal = Schema.decodeUnknownOption(Proposal)

/**
 * The author's proposal in the conversation: the agent it proposes, what it changes, and the two
 * ways to take it, "Open in the editor" or "Save". Nothing is saved until I click.
 */
export const ProposalCard = ({ use }: ToolCardProps) => {
  const t = useT(AgentMessages)
  const text = useText()
  const taglines = useTaglines()
  const where = useWhereWords()
  const iconOf = useKindIcon()
  const looks = useActionLooks()
  const host = useHost()
  const agents = useAtomValue(agentsAtom)
  const catalogRead = useAtomValue(catalogAtom)
  const kindLabel = useKindLabel(
    AsyncResult.isSuccess(catalogRead) ? catalogRead.value.targetKinds : [],
  )
  const save = useAtomSet(saveAgentAtom, { mode: "promiseExit" })
  const setSaved = useAtomSet(savedAgentAtom)
  const [failure, setFailure] = useState<Text | null>(null)
  const [pending, setPending] = useState(false)

  const proposal = Option.getOrNull(decodeProposal(use.input))
  const entries = AsyncResult.isSuccess(agents) ? agents.value : []
  const previous = proposal?.previous ?? null
  const entry =
    previous === null
      ? undefined
      : entries.find((one) => one.name === previous && one.document !== null)
  const current = entry?.document ?? null
  // A change of an agent goes to its editor; a new one, or one that is gone, to a draft of its own.
  const setDraft = useAtomSet(agentDraftAtom(draftKey(previous ?? proposal?.document.name ?? "")))
  const createDraft = useAtomSet(createAgentDraftAtom, { mode: "promiseExit" })
  // The same until it is made: clicked twice, or again after a failure, it is one draft.
  const draftId = useRef(newDraftId(Date.now(), Math.random()))

  if (proposal === null) {
    return <p className="text-small text-secondary">{t("proposal.unreadable")}</p>
  }
  const { document, why } = proposal
  const gone = previous !== null && AsyncResult.isSuccess(agents) && current === null
  // Its own problems, and what this project lacks for it (a kind, an operation, a field). Only
  // once the catalog is read: before, every kind would look missing.
  const problems = [
    ...agentIssues(document),
    ...(AsyncResult.isSuccess(catalogRead) ? environmentIssues(document, catalogRead.value) : []),
  ]
  const changes = current === null ? [] : changedSections(current, document)
  // Already on disk as proposed: the agent it changes, or the new one once saved.
  const twin = entries.find((one) => one.name === document.name)?.document ?? null
  const same = twin !== null && sameDocument(twin, document)
  const label = document.label === "" ? document.name : document.label
  // As proposed: the catalog holds the agent as it is saved, or not at all.
  const look = subjectLookOf(looks, {
    subject: { kind: AGENT_KIND, name: document.name },
    button: buttonLookOf(document.button),
  })

  const openInEditor = async () => {
    if (current !== null && entry !== undefined) {
      const base = draftOfSaved(current, entry.digest)
      setDraft({ draft: { ...base, document }, touched: [], showAll: true, origin: null })
      navigate(editorRoute(current.name))
      return
    }
    // What Claude proposes is nowhere else: the draft is made with it, then opened.
    const exit = await createDraft({ payload: { id: draftId.current, document, origin: null } })
    if (Exit.isFailure(exit)) {
      setFailure(failureTextOf(exit))
      return
    }
    draftId.current = newDraftId(Date.now(), Math.random())
    navigate(draftRoute(exit.value.id))
  }

  const onSave = async () => {
    setPending(true)
    const exit = await save({
      payload: {
        document,
        previous: current === null ? null : previous,
        base: entry?.digest ?? null,
      },
    })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      setFailure(null)
      // The editor's draft of it, if I opened the proposal there, is now saved.
      setDraft(null)
      setSaved(exit.value.name)
      host.toast({ tone: "success", title: AgentMessages.text("proposal.savedToast", { label }) })
    } else setFailure(failureTextOf(exit))
  }

  return (
    <article
      className="flex flex-col gap-3 rounded-lg border border-subtle bg-raised p-4"
      data-testid="agent-proposal"
    >
      <header className="flex items-start gap-3">
        <KindIcon icon={look.icon} tint={look.tint} size={32} label={t("kind")} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="text-body font-semibold text-primary">
            {current === null
              ? t("proposal.newTitle", { label })
              : t("proposal.editTitle", { label: current.label || current.name })}
          </h3>
          <p className="font-mono text-small break-all text-secondary">
            agents/{document.name}.json
          </p>
        </div>
      </header>
      {why.trim() === "" ? null : <p className="text-body text-primary">{why}</p>}
      {changes.length === 0 ? null : (
        <p className="text-small text-secondary">
          {t("proposal.changes", {
            fields: changes.map((section) => t(SECTION_TITLES[section])).join(", "),
          })}
        </p>
      )}
      <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-small">
        <dt className="text-secondary">{t("details.targets")}</dt>
        <dd className="flex min-w-0 flex-wrap gap-1">
          {(document.bindings.length === 0 ? [null] : document.bindings.map((one) => one.kind)).map(
            (kind) => {
              const Icon = iconOf(kind)
              return (
                <span
                  key={kind ?? "workspace"}
                  className="inline-flex items-center gap-1 rounded-md bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-secondary"
                >
                  <Icon aria-hidden className="size-3" />
                  {kindLabel(kind)}
                </span>
              )
            },
          )}
        </dd>
        <dt className="text-secondary">{t("details.inputs")}</dt>
        <dd className="flex min-w-0 flex-wrap gap-1">
          {document.inputs.length === 0 ? (
            <span className="text-tertiary">{t("list.none")}</span>
          ) : (
            document.inputs.map((input) => <PlaceholderChip key={input.name} name={input.name} />)
          )}
        </dd>
        <dt className="text-secondary">{t("details.where")}</dt>
        <dd className="min-w-0 text-primary">{where(document)}</dd>
        <dt className="text-secondary">{t("details.claude")}</dt>
        <dd className="flex min-w-0 flex-wrap gap-1">
          {taglines(document).map((line) => (
            <span
              key={line}
              className="rounded-md bg-sunken px-1.5 py-0.5 text-[11px] text-secondary"
            >
              {line}
            </span>
          ))}
        </dd>
      </dl>
      <Disclosure title={t("details.instructions")}>
        <PromptBlock
          source={document.instructions}
          placeholders={document.inputs.map((one) => one.name)}
          className="max-h-64 overflow-auto rounded-lg border border-subtle bg-sunken/60 px-3 py-2"
        />
      </Disclosure>
      {problems.length === 0 ? null : (
        <Banner tone="waiting">{problems.map((issue) => text(issueText(issue))).join(" ")}</Banner>
      )}
      {gone ? <Banner tone="neutral">{t("proposal.gone")}</Banner> : null}
      {failure === null ? null : (
        <Banner tone="danger" onDismiss={() => setFailure(null)}>
          <TextView text={failure} />
        </Banner>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {same ? (
          <>
            <StatusBadge tone="success" icon={Check} label={t("proposal.same")} />
            <Button
              variant="secondary"
              size="sm"
              icon={SquarePen}
              href={hrefOf(editorRoute(document.name))}
              aria-label={`${t("proposal.openSaved")} · ${label}`}
            >
              {t("proposal.openSaved")}
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="secondary"
              size="sm"
              icon={SquarePen}
              onClick={() => void openInEditor()}
            >
              {t("proposal.open")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              pending={pending}
              disabledReason={
                problems.length === 0 ? undefined : t("editor.issues", { count: problems.length })
              }
              onClick={() => void onSave()}
            >
              {t("proposal.save")}
            </Button>
          </>
        )}
      </div>
    </article>
  )
}
