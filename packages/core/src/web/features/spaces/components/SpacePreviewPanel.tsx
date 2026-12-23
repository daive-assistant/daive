import type { SpaceFollow, SpacePreview } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { ErrorState, SkeletonText } from "@daive/sdk/ui"
import { catalogValueAtom, loadableOf, useTargetKindIcon } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Folder } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { workspacesAtom } from "../../workspaces/index.ts"
import { spacePreviewAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import { TargetWords } from "./Board.tsx"

/** The targets of one kind the preview names; the rest is counted. */
const NAMED = 6

export interface Previewed {
  /** What it holds, or what it held a moment ago; `null` before the first answer. */
  readonly preview: SpacePreview | null
  readonly failure: ReactNode
}

/** What a space that followed `follows` would hold, live: the last answer stays while I pick. */
export const useSpacePreview = (follows: ReadonlyArray<SpaceFollow>): Previewed => {
  const state = loadableOf(useAtomValue(spacePreviewAtom(JSON.stringify(follows))))
  const now = state._tag === "Ready" ? state.value : null
  const [last, setLast] = useState<SpacePreview | null>(null)
  useEffect(() => {
    if (now !== null) setLast(now)
  }, [now])
  return {
    preview: follows.length === 0 ? null : (now ?? last),
    failure: state._tag === "Failed" ? state.error : null,
  }
}

/** The names of the workspaces `ids`, in their order. */
export const useWorkspaceNames = (
  ids: ReadonlyArray<string>,
): ReadonlyArray<{ readonly id: string; readonly name: string }> => {
  const state = loadableOf(useAtomValue(workspacesAtom))
  const all = state._tag === "Ready" ? state.value : []
  return ids.flatMap((id) => {
    const found = all.find((one) => one.id === id)
    return found === undefined ? [] : [{ id, name: found.name }]
  })
}

/** What the space would hold, beside its assistant: by kind, then the workspaces it touches. */
export const SpacePreviewPanel = ({
  empty,
  previewed: { preview, failure },
}: {
  /** It follows nothing yet. */
  readonly empty: boolean
  readonly previewed: Previewed
}) => {
  const t = useT(SpacesWebMessages)
  const catalog = useAtomValue(catalogValueAtom)
  const iconOf = useTargetKindIcon()
  const places = useWorkspaceNames(preview?.workspaces ?? [])
  const kinds = [...new Set(preview?.targets.map(({ target }) => target.ref.kind))]
  return (
    <section
      aria-label={t("preview.title")}
      data-testid="space-preview"
      className="flex flex-col gap-4 rounded-2xl border border-default bg-raised p-4 shadow-xs"
    >
      <h3 className="text-body font-semibold text-primary">{t("preview.title")}</h3>
      {empty ? (
        <p className="text-small text-secondary">{t("preview.empty")}</p>
      ) : failure !== null && preview === null ? (
        <ErrorState title={t("preview.failed")} message={failure} />
      ) : preview === null ? (
        <SkeletonText lines={4} />
      ) : (
        <>
          <p role="status" className="text-small text-secondary">
            {preview.total === 0
              ? t("preview.nothing")
              : t("card.targets", { count: preview.total })}
          </p>
          {kinds.map((kind) => {
            const Icon = iconOf(kind)
            const info = catalog?.targetKinds.find((one) => one.kind === kind)
            const targets = preview.targets.filter(({ target }) => target.ref.kind === kind)
            return (
              <div key={kind} className="flex min-w-0 flex-col gap-1.5">
                <h4 className="flex items-center gap-1.5 text-small font-medium text-secondary">
                  <Icon aria-hidden className="size-3.5 text-tertiary" />
                  {info === undefined ? kind : <TextView text={info.plural} />}
                </h4>
                <ul className="flex flex-col gap-1 text-small text-primary">
                  {targets.slice(0, NAMED).map(({ target }) => (
                    <li key={target.ref.id} title={target.title}>
                      <TargetWords target={target} />
                    </li>
                  ))}
                </ul>
                {targets.length > NAMED ? (
                  <p className="text-small text-tertiary">
                    {t("preview.more", { count: targets.length - NAMED })}
                  </p>
                ) : null}
              </div>
            )
          })}
          <div className="flex flex-col gap-1.5 border-t border-subtle pt-3">
            <h4 className="text-small font-medium text-secondary">{t("preview.workspaces")}</h4>
            {places.length === 0 ? (
              <p className="text-small text-tertiary">{t("preview.noWorkspace")}</p>
            ) : (
              <ul className="flex flex-col gap-1 text-small text-primary">
                {places.map(({ id, name }) => (
                  <li key={id} className="flex min-w-0 items-center gap-1.5">
                    <Folder aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                    <span className="truncate">{name}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  )
}
