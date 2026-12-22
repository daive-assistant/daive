import {
  isListType,
  isRecordType,
  type Launchable,
  VARIABLES_MODULE,
  type Value,
  type VariableDocument,
  variableRef,
} from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { CopyButton, KindIcon, PreviewCard, SkeletonText } from "@daive/sdk/ui"
import { hrefOf, useSubjectLook } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Braces, Code, Link2, List, Variable } from "lucide-react"
import { variableUsesAtom } from "../data/variables.ts"
import { VariablesWebMessages } from "../messages.ts"

/** The icon of a variable: a list, an object, or one value. */
export const VariableIcon = ({
  document,
  size = 32,
}: {
  readonly document: Pick<VariableDocument, "type"> | null
  readonly size?: 32 | 36 | undefined
}) => {
  const type = document?.type
  const icon =
    type === undefined ? Variable : isListType(type) ? List : isRecordType(type) ? Braces : Variable
  return <KindIcon icon={icon} tint="violet" size={size} label="" />
}

const SHOWN_ITEMS = 6

const plain = (value: Value): string => (typeof value === "string" ? value : JSON.stringify(value))

/** A value on one line: the first items of a list, else the value itself, cut. */
export const ValueGlance = ({ value }: { readonly value: Value }) => {
  const parts = Array.isArray(value) ? value.slice(0, SHOWN_ITEMS) : [value]
  const more = Array.isArray(value) ? value.length - parts.length : 0
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      {parts.map((one, index) => (
        <code
          key={index}
          className="max-w-full min-w-0 truncate rounded-md bg-sunken px-1.5 py-0.5 font-mono text-mono-sm text-primary"
        >
          {plain(one)}
        </code>
      ))}
      {more === 0 ? null : <span className="px-1 text-caption text-tertiary">+{more}</span>}
    </span>
  )
}

const NONE: ReadonlyArray<Launchable> = []

/** The actions that use the variable `name`; `null` while they are not known. */
export const useUsers = (name: string): ReadonlyArray<Launchable> | null => {
  const uses = useAtomValue(variableUsesAtom)
  return uses === null ? null : (uses.get(name) ?? NONE)
}

/** The actions `users`, each a link to where I edit it. */
export const Users = ({ users }: { readonly users: ReadonlyArray<Launchable> }) => {
  const show = useText()
  const lookOf = useSubjectLook()
  return (
    <ul className="-mx-2 flex flex-col" data-testid="variable-users">
      {users.map(({ subject, label, editor }) => {
        const look = lookOf(subject)
        const inside = (
          <>
            <KindIcon icon={look.icon} tint={look.tint} size={24} label="" />
            <span className="min-w-0 truncate text-small font-medium text-primary">
              {show(label)}
            </span>
          </>
        )
        const box = "flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-2"
        return (
          <li key={`${subject.kind}:${subject.name}`}>
            {editor === undefined ? (
              <span className={box}>{inside}</span>
            ) : (
              <a
                href={hrefOf(editor)}
                className={`${box} hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus`}
              >
                {inside}
              </a>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** What uses the variable, on its page. */
export const UsedBy = ({ users }: { readonly users: ReadonlyArray<Launchable> | null }) => {
  const t = useT(VariablesWebMessages)
  return (
    <PreviewCard title={t("uses.title")} icon={Link2}>
      {users === null ? (
        <div role="status" aria-label={t("uses.loading")}>
          <SkeletonText lines={2} />
        </div>
      ) : users.length === 0 ? (
        <p className="text-small text-secondary">{t("uses.none")}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <Users users={users} />
          <p className="text-caption text-tertiary">{t("uses.help")}</p>
        </div>
      )}
    </PreviewCard>
  )
}

const Line = ({ label, code }: { readonly label: string; readonly code: string }) => {
  const t = useT(VariablesWebMessages)
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-caption text-secondary">{label}</span>
      <span className="flex min-w-0 items-start gap-1 rounded-lg bg-sunken py-1 pr-1 pl-2.5">
        <code className="min-w-0 flex-1 py-1 font-mono text-mono-sm break-words text-primary">
          {code}
        </code>
        <CopyButton value={code} size="sm" label={t("use.copy")} />
      </span>
    </div>
  )
}

/** How a script imports the variable `name`, and how an instruction names it, to copy. */
export const HowToUse = ({ name }: { readonly name: string }) => {
  const t = useT(VariablesWebMessages)
  return (
    <PreviewCard title={t("use.title")} icon={Code}>
      {name === "" ? (
        <p className="text-small text-secondary">{t("use.unnamed")}</p>
      ) : (
        <div className="flex min-w-0 flex-col gap-3">
          <Line label={t("use.code")} code={`import { ${name} } from "${VARIABLES_MODULE}"`} />
          <Line label={t("use.reference")} code={`{{ ${variableRef(name)} }}`} />
        </div>
      )}
    </PreviewCard>
  )
}
