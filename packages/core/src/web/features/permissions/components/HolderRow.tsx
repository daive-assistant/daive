import {
  actsAlone,
  type Permission,
  type PermissionHolder,
  type PermissionOption,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Badge, Button, InlineStatus, SegmentedControl } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { ChevronRight, Hand, Zap } from "lucide-react"
import { useId, useState } from "react"
import { setPermissionsAtom } from "../data/permissions.ts"
import { PermissionsWebMessages } from "../messages.ts"
import { commonValue, settableTogether } from "../model/sections.ts"
import { Locked, Row } from "./Row.tsx"
import { useChange } from "./useChange.tsx"

interface ControlProps {
  readonly owner: string
  readonly book: string
  readonly holder: PermissionHolder
  /** What it sets, together. */
  readonly permissions: ReadonlyArray<Permission>
  readonly label: string
}

/** Whether `permissions` ask me: none chosen when they differ. */
const PermissionControl = ({ owner, book, holder, permissions, label }: ControlProps) => {
  const show = useText()
  const set = useAtomSet(setPermissionsAtom(`${owner}.${book}/${holder.id}`), {
    mode: "promiseExit",
  })
  const { state, pending, change } = useChange((value: string) =>
    set({
      owner,
      book,
      holder: holder.id,
      digest: holder.digest,
      values: Object.fromEntries(permissions.map((one) => [one.id, value])),
    }),
  )
  const options: ReadonlyArray<PermissionOption> = permissions[0]?.options ?? []
  return (
    <>
      <InlineStatus state={state} />
      <SegmentedControl
        aria-label={label}
        size="sm"
        value={pending ?? commonValue(permissions) ?? ""}
        onChange={(value) => void change(value)}
        options={options.map((one) => ({
          value: one.value,
          label: show(one.label),
          icon: one.alone ? Zap : Hand,
          disabled: pending !== null,
        }))}
      />
    </>
  )
}

/** One thing a holder does, on its own line. */
const PermissionLine = ({
  owner,
  book,
  holder,
  permission,
}: Omit<ControlProps, "permissions" | "label"> & { readonly permission: Permission }) => {
  const t = useT(PermissionsWebMessages)
  const show = useText()
  const label = show(permission.label)
  return (
    <li className="flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-1.5 py-2 pr-4 pl-10">
      <span className="flex min-w-0 flex-1 basis-48 flex-wrap items-baseline gap-x-2">
        <span className="min-w-0 break-words text-small text-primary">{label}</span>
        {permission.detail === undefined || permission.detail === label ? null : (
          <code className="min-w-0 font-mono text-mono-sm break-all text-tertiary">
            {permission.detail}
          </code>
        )}
      </span>
      <span className="flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1">
        {permission.locked !== undefined ? (
          <Locked>
            <TextView text={permission.locked} />
          </Locked>
        ) : holder.review !== undefined ? null : (
          <PermissionControl
            owner={owner}
            book={book}
            holder={holder}
            permissions={[permission]}
            label={label}
          />
        )}
        {holder.review !== undefined && permission.locked === undefined ? t("always") : null}
      </span>
    </li>
  )
}

/**
 * Something of mine that acts (a script, an agent): one gesture sets all it does, and it unfolds
 * each of them. One that waits for my review asks me for everything, and leads to its page.
 */
export const HolderRow = ({
  owner,
  book,
  holder,
  found,
}: Pick<ControlProps, "owner" | "book" | "holder"> & {
  /** The search found one of its permissions: it opens on them. */
  readonly found: boolean
}) => {
  const t = useT(PermissionsWebMessages)
  const show = useText()
  const id = useId()
  const [unfolded, setUnfolded] = useState(false)
  const name = show(holder.label)
  const [only] = holder.permissions
  const several = holder.permissions.length > 1
  const open = several && (unfolded || found)
  const together = settableTogether(holder)
  const alone = holder.permissions.filter((one) => actsAlone(holder, one)).length
  const said = holder.permissions.map((one) => show(one.label)).join(", ")
  return (
    <Row
      title={name}
      route={holder.route}
      mark={
        holder.review !== undefined ? (
          <Badge tone="waiting">{t("toReview")}</Badge>
        ) : several && alone > 0 && alone < holder.permissions.length ? (
          <span className="text-small text-tertiary">
            {t("countAlone", { alone, count: holder.permissions.length })}
          </span>
        ) : undefined
      }
      description={
        holder.review !== undefined ? (
          <TextView text={holder.review} />
        ) : several ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            aria-label={t("unfold", { name })}
            onClick={() => setUnfolded(!open)}
            className="group/more inline-flex max-w-full min-w-0 items-start gap-1 rounded-sm text-left hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
          >
            <ChevronRight
              aria-hidden
              className="mt-0.5 size-3.5 shrink-0 text-tertiary transition-transform duration-base ease-out group-aria-expanded/more:rotate-90"
            />
            <span className="line-clamp-1 min-w-0">{said}</span>
          </button>
        ) : only?.locked !== undefined ? (
          <>
            {said}. <TextView text={only.locked} />
          </>
        ) : (
          said
        )
      }
      control={
        holder.review !== undefined ? (
          holder.route === undefined ? undefined : (
            <Button size="sm" variant="secondary" href={hrefOf(holder.route)}>
              {t("review")}
            </Button>
          )
        ) : together.length > 0 ? (
          <PermissionControl
            owner={owner}
            book={book}
            holder={holder}
            permissions={together}
            label={several ? t("all", { name }) : name}
          />
        ) : several ? undefined : (
          <Locked>{t(alone > 0 ? "lockedAuto" : "always")}</Locked>
        )
      }
    >
      {open ? (
        <ul
          id={id}
          className="flex flex-col divide-y divide-subtle border-t border-subtle bg-sunken/40"
        >
          {holder.permissions.map((permission) => (
            <PermissionLine
              key={permission.id}
              owner={owner}
              book={book}
              holder={holder}
              permission={permission}
            />
          ))}
        </ul>
      ) : null}
    </Row>
  )
}
