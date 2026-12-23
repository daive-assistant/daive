import {
  type FieldType,
  isOutsideWorkspaces,
  issueText,
  subjectKey,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import {
  Button,
  Chip,
  Highlight,
  IconButton,
  KindIcon,
  Menu,
  rangesOf,
  Tooltip,
} from "@daive/sdk/ui"
import {
  hrefOf,
  navigate,
  SchemaFitBadge,
  useActionLinks,
  useLaunch,
  useSubjectLook,
  useTypeWords,
} from "@daive/sdk/web"
import { Copy, Ellipsis, Pencil, Play, Sparkles, Trash2, TriangleAlert } from "lucide-react"
import { ScriptMessages } from "../../messages.ts"
import { SCRIPT_KIND, type ScriptInfo } from "../../shared/script.ts"
import { targetOnlyKinds } from "../model/list.ts"
import { editorRoute, newRoute } from "../routes.ts"
import { useAuthorWriting } from "./AuthorDock.tsx"
import { useKindIcon, useKindLabel } from "./labels.ts"

/** `iid (number), label (text)`. */
const useFields = () => {
  const t = useT(ScriptMessages)
  const typeLabel = useTypeWords()
  return (items: ReadonlyArray<{ readonly name: string; readonly type: FieldType }>) =>
    items.map((one) => t("type.field", { name: one.name, type: typeLabel(one.type) })).join(", ")
}

/**
 * `inputs → outputs`, said only when there is something to say: "→ count (number)" for a script
 * that needs nothing, "iid (number)" for one that gives nothing back.
 */
const Signature = ({ script }: { readonly script: ScriptInfo }) => {
  const fields = useFields()
  const { inputs, outputs } = script.file
  if (inputs.length === 0 && outputs.length === 0) return null
  return (
    <span className="min-w-0 truncate font-mono text-mono-sm text-secondary">
      {fields(inputs)}
      {outputs.length === 0 ? null : (
        <>
          {inputs.length === 0 ? "" : " "}
          <span aria-hidden className="text-tertiary">
            →
          </span>{" "}
          {fields(outputs)}
        </>
      )}
    </span>
  )
}

/** The kinds it launches from, each a chip with its icon; by hand, the workspace's, or nothing. */
const KindChips = ({ script }: { readonly script: ScriptInfo }) => {
  const t = useT(ScriptMessages)
  const kindLabel = useKindLabel()
  const iconOf = useKindIcon()
  const kinds = script.file.bindings.map((binding) => binding.kind)
  if (kinds.length === 0) {
    if (isOutsideWorkspaces(script.file)) {
      return <Chip title={t("list.byHandAnywhere")}>{t("list.noWorkspace")}</Chip>
    }
    return (
      <Chip icon={iconOf(WORKSPACE_KIND)} title={t("list.byHand")}>
        {kindLabel(WORKSPACE_KIND)}
      </Chip>
    )
  }
  return kinds.map((kind) => (
    <Chip key={kind} icon={iconOf(kind)}>
      {kindLabel(kind)}
    </Chip>
  ))
}

/**
 * One script of the list: its tile; its title and its problems; its name in mono and what it
 * does; `inputs → outputs` and the kinds it launches from; then ⋯ (duplicate, delete), Edit with
 * Claude, Edit and Launch. A script that launches from a target only cannot be launched from here: Launch says so,
 * and where to go.
 */
export const ScriptRow = ({
  script,
  query,
  glowing,
  onDelete,
}: {
  readonly script: ScriptInfo
  /** What the search asks: the title and the description show where it matches. */
  readonly query: string
  /** Just saved: the row says so for a moment. */
  readonly glowing: boolean
  /** Asks first. */
  readonly onDelete: (script: ScriptInfo) => void
}) => {
  const t = useT(ScriptMessages)
  const text = useText()
  const f = useFormatters()
  const kindLabel = useKindLabel()
  const launch = useLaunch()
  const links = useActionLinks(SCRIPT_KIND)
  const look = useSubjectLook()({ kind: SCRIPT_KIND, name: script.name })
  const { file } = script
  const problems = script.issues.length
  const broken = problems > 0
  const titled = (file.title?.trim() ?? "") !== ""
  const title = titled ? (file.title as string) : script.name
  const onTarget = targetOnlyKinds(script)
  // My launch approves the folder as it is: not while Claude may write in it.
  const writing = useAuthorWriting({ script: script.name })
  const blocked = broken
    ? t("list.fixFirst")
    : writing
      ? t("editor.launchWhileWriting")
      : onTarget === null
        ? undefined
        : t("list.fromTargetOnly", { kinds: f.list(onTarget.map(kindLabel)) })

  return (
    <div
      data-script={script.name}
      data-glow={glowing ? "" : undefined}
      className={`flex items-start gap-3 px-4 py-3 transition-colors duration-700 ${
        glowing ? "bg-tint-violet" : ""
      }`}
    >
      <KindIcon
        icon={broken ? TriangleAlert : look.icon}
        tint={broken ? "rose" : look.tint}
        size={28}
        label={t("kind")}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <a
            data-row-link=""
            href={hrefOf(editorRoute(script.name))}
            className="truncate text-body font-medium text-primary hover:text-accent focus-visible:underline focus-visible:outline-none"
          >
            <Highlight text={title} ranges={rangesOf(title, query)} />
          </a>
          {broken ? (
            <Tooltip
              content={
                <ul className="flex flex-col gap-1">
                  {script.issues.map((issue, index) => (
                    <li key={index}>{text(issueText(issue))}</li>
                  ))}
                </ul>
              }
            >
              <span>
                <Chip tone="danger" icon={TriangleAlert}>
                  {t("list.issues", { count: problems })}
                </Chip>
              </span>
            </Tooltip>
          ) : null}
          <SchemaFitBadge holder={subjectKey({ kind: SCRIPT_KIND, name: script.name })} />
        </div>
        <p className="min-w-0 truncate text-small text-secondary" title={file.description}>
          {titled ? (
            <>
              <span className="font-mono text-mono-sm text-tertiary">
                <Highlight text={script.name} ranges={rangesOf(script.name, query)} />
              </span>
              <span aria-hidden className="text-disabled">
                {" · "}
              </span>
            </>
          ) : null}
          <Highlight text={file.description} ranges={rangesOf(file.description, query)} />
        </p>
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5 text-caption">
          <Signature script={script} />
          <KindChips script={script} />
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Menu
          aria-label={t("list.moreActions", { name: script.name })}
          align="end"
          trigger={
            <IconButton
              icon={Ellipsis}
              size="sm"
              label={t("list.moreActions", { name: script.name })}
            />
          }
          items={[
            {
              key: "duplicate",
              label: t("menu.duplicate"),
              icon: Copy,
              onSelect: () => navigate(newRoute({ from: script.name })),
            },
            ...links.map((link) => ({
              key: link.id,
              label: text(link.label),
              ...(link.icon === undefined ? {} : { icon: link.icon }),
              href: hrefOf(link.route(script.name)),
            })),
            { type: "separator", key: "separator" },
            {
              key: "delete",
              label: t("menu.delete"),
              icon: Trash2,
              tone: "danger",
              onSelect: () => onDelete(script),
            },
          ]}
        />
        <IconButton
          icon={Sparkles}
          variant="secondary"
          size="sm"
          label={t("list.editWithClaudeOf", { name: title })}
          href={hrefOf(editorRoute(script.name, true))}
        />
        <Button
          variant="secondary"
          size="sm"
          icon={Pencil}
          href={hrefOf(editorRoute(script.name))}
          aria-label={t("list.editOf", { name: title })}
        >
          {t("menu.edit")}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          icon={Play}
          disabledReason={blocked}
          aria-label={t("list.launchOf", { name: title })}
          onClick={() => launch({ targets: [], subject: { kind: SCRIPT_KIND, name: script.name } })}
        >
          {t("menu.launch")}
        </Button>
      </div>
    </div>
  )
}
