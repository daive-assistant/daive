import { DEFAULT_LATE, type LatePolicy } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { DataList, Disclosure, Field } from "@daive/sdk/ui"
import { hrefOf, LateField, pluginRoute, usePluginActive } from "@daive/sdk/web"
import { ScheduleMessages } from "../../../messages.ts"
import type { ScheduleDocument } from "../../../shared/document.ts"
import type { StartLine } from "../../model/startLine.ts"

/** The plugin whose editor « Make it an agent » opens, when the project has it. */
const AGENTS = "agents"

/** How it runs: a time missed, how it starts, a time that comes while it runs, this machine. */
export const StartsSection = ({
  document,
  start,
  isNew,
  onLate,
}: {
  readonly document: ScheduleDocument
  readonly start: StartLine
  readonly isNew: boolean
  readonly onLate: (late: LatePolicy) => void
}) => {
  const t = useT(ScheduleMessages)
  const agentsActive = usePluginActive(AGENTS)
  return (
    <>
      <Field label={t("form.late")}>
        {(ids) => (
          <LateField
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={document.late ?? DEFAULT_LATE}
            onChange={onLate}
          />
        )}
      </Field>
      <DataList
        items={[
          {
            key: t("pane.howItStarts"),
            value: (
              <span className={start.blocks ? "text-warning" : undefined}>
                <TextView text={start.text} />
                {start.makeAgent === true && agentsActive ? (
                  <a
                    className="ml-1.5 text-accent hover:underline"
                    href={hrefOf(pluginRoute(AGENTS, "/new"))}
                  >
                    {t("sentence.makeAgent")}
                  </a>
                ) : null}
              </span>
            ),
          },
          { key: t("pane.meanwhile"), value: t("pane.meanwhileValue") },
          {
            key: t("editor.machine"),
            value: t(isNew ? "editor.machineNew" : "editor.machineEdit"),
          },
        ]}
      />
      {start.notHeld === undefined ? null : (
        <Disclosure title={t("sentence.notHeld")}>
          <p className="text-small text-secondary">
            <TextView text={start.notHeld} />
          </p>
        </Disclosure>
      )}
    </>
  )
}
