import { useT } from "@daive/sdk/i18n/react"
import { SpecsEditor, useStillFilled } from "@daive/sdk/web"
import { ScriptMessages } from "../../../messages.ts"
import { insertTextOf, withInputs } from "../../model/draft.ts"
import { ExampleFields } from "./ExampleFields.tsx"
import { PaneHeading, type PaneProps } from "./shared.tsx"

/** What a script asks and gives: its inputs, with the example a test starts with, then its outputs. */
export const IoPane = ({ draft, change, issues, place }: PaneProps) => {
  const t = useT(ScriptMessages)
  const { inputs, outputs, bindings } = draft.file
  const stillFilled = useStillFilled(bindings)
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-2" aria-label={t("editor.inputs")}>
        <PaneHeading>{t("editor.inputs")}</PaneHeading>
        <SpecsEditor
          kind="inputs"
          place={`${place}:inputs`}
          specs={inputs}
          issues={issues}
          refOf={(path) => insertTextOf(path.join("."))}
          stillRead={stillFilled}
          onChange={(next) =>
            change((current) => ({ ...current, file: withInputs(current.file, next) }))
          }
        />
        <ExampleFields draft={draft} change={change} />
      </section>
      <section className="flex flex-col gap-2" aria-label={t("editor.outputs")}>
        <PaneHeading>{t("editor.outputs")}</PaneHeading>
        <SpecsEditor
          kind="outputs"
          place={`${place}:outputs`}
          specs={outputs}
          issues={issues}
          onChange={(next) =>
            change((current) => ({ ...current, file: { ...current.file, outputs: next } }))
          }
        />
      </section>
    </div>
  )
}
