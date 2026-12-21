import { useT } from "@daive/sdk/i18n/react"
import { AsyncContent, Button, EmptyState, ListSkeleton, Page, PageHeader } from "@daive/sdk/ui"
import { loadableOf, type QueryCodec, useRouteQuery } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { ArrowLeft, Plus } from "lucide-react"
import { useState } from "react"
import { ScheduleMessages } from "../../messages.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { ScheduleForm } from "../components/ScheduleForm.tsx"
import { labelOf, ScheduleList } from "../components/ScheduleList.tsx"
import { SchedulePane } from "../components/SchedulePane.tsx"
import { TurnOnDialog } from "../components/TurnOnDialog.tsx"
import { useScheduleWorld } from "../components/world.ts"
import { schedulesAtom } from "../data/atoms.ts"

/** The page's query: the schedule open (`name`) and whether its form is (`edit`); no name: a new one. */
interface ScheduleQuery {
  readonly name: string | null
  readonly edit: boolean
}

const QUERY: QueryCodec<ScheduleQuery> = {
  decode: (params) => ({ name: params.get("name"), edit: params.get("edit") === "1" }),
  encode: (query) => {
    const params = new URLSearchParams()
    if (query.name !== null) params.set("name", query.name)
    if (query.edit) params.set("edit", "1")
    const text = params.toString()
    return text === "" ? "" : `?${text}`
  },
}

/** Back to every schedule. */
const BackLink = ({ onClick }: { readonly onClick: () => void }) => {
  const t = useT(ScheduleMessages)
  return (
    <div>
      <Button size="sm" variant="ghost" icon={ArrowLeft} onClick={onClick}>
        {t("list.back")}
      </Button>
    </div>
  )
}

/**
 * The schedules (`/p/schedules`): every schedule, those on here then those not, and one of them
 * open in place of the list (`?name=`), its form in place (`&edit=1`). `?edit=1` alone is a new
 * schedule's form.
 */
export const SchedulesPage = () => {
  const t = useT(ScheduleMessages)
  const schedules = useAtomValue(schedulesAtom)
  const world = useScheduleWorld()
  const [query, update] = useRouteQuery(QUERY)
  const [turningOn, setTurningOn] = useState<ScheduleEntry | null>(null)
  const open = (name: string | null, edit = false) =>
    update(() => ({ name, edit }), { replace: false })

  return (
    <Page
      width="full"
      header={
        <PageHeader
          title={t("page.title")}
          documentTitle={t("page.title")}
          description={t("page.description")}
          actions={
            <Button variant="primary" icon={Plus} onClick={() => open(null, true)}>
              {t("page.new")}
            </Button>
          }
        />
      }
    >
      <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-6">
        <AsyncContent
          state={loadableOf(schedules)}
          skeleton={<ListSkeleton />}
          errorTitle={t("list.errorTitle")}
        >
          {(all) => {
            if (query.name === null && query.edit) {
              return (
                <div className="flex flex-col gap-4">
                  <BackLink onClick={() => open(null)} />
                  <h2 className="text-title font-semibold text-primary">{t("form.newTitle")}</h2>
                  <ScheduleForm
                    entry={null}
                    world={world}
                    onDone={(name) => open(name)}
                    onCancel={() => open(null)}
                  />
                </div>
              )
            }
            if (query.name !== null) {
              const entry = all.find((one) => one.name === query.name)
              if (entry === undefined) {
                return (
                  <EmptyState
                    size="section"
                    title={t("list.unknown", { name: query.name })}
                    primary={
                      <Button variant="secondary" onClick={() => open(null)}>
                        {t("list.back")}
                      </Button>
                    }
                  />
                )
              }
              return (
                <div className="flex flex-col gap-4">
                  <BackLink onClick={() => open(null)} />
                  {query.edit && entry.document !== null ? (
                    <>
                      <h2 className="text-title font-semibold text-primary">{labelOf(entry)}</h2>
                      <ScheduleForm
                        key={entry.name}
                        entry={entry}
                        world={world}
                        onDone={(name) => open(name)}
                        onCancel={() => open(entry.name)}
                      />
                    </>
                  ) : (
                    <SchedulePane
                      entry={entry}
                      world={world}
                      onEdit={() => open(entry.name, true)}
                      onClose={() => open(null)}
                      onTurnOn={setTurningOn}
                    />
                  )}
                </div>
              )
            }
            return (
              <ScheduleList
                entries={all}
                world={world}
                onTurnOn={setTurningOn}
                onNew={() => open(null, true)}
              />
            )
          }}
        </AsyncContent>
      </div>
      <TurnOnDialog entry={turningOn} world={world} onClose={() => setTurningOn(null)} />
    </Page>
  )
}
