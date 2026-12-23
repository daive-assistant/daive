import type { Value } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button, Disclosure, SchemaFields } from "@daive/sdk/ui"
import { inputFieldsOf } from "@daive/sdk/web"
import { RotateCcw } from "lucide-react"
import { ScriptMessages } from "../../../messages.ts"
import { exampleInputsOf, withExample } from "../../model/example.ts"
import type { PaneProps } from "./shared.tsx"

/**
 * The example data **Test** starts with, input by input: made up from the types until I write mine,
 * which is then kept in `script.json`. A target is always made up: it is not shown here.
 */
export const ExampleFields = ({ draft, change }: Pick<PaneProps, "draft" | "change">) => {
  const t = useT(ScriptMessages)
  const { file } = draft
  const fields = inputFieldsOf(
    file.inputs.filter(({ type }) => !(typeof type === "object" && "target" in type)),
  )
  if (fields.length === 0) return null
  const kept = Object.keys(file.example ?? {}).length > 0
  return (
    <Disclosure
      title={t("editor.example")}
      meta={t(kept ? "editor.exampleKept" : "editor.exampleMadeUp")}
    >
      <div className="flex flex-col gap-5 pt-2">
        <p className="text-small text-secondary">{t("editor.exampleHelp")}</p>
        <SchemaFields
          fields={fields.map((field) => ({ ...field, required: false }))}
          values={exampleInputsOf(file)}
          onChange={(name, value) =>
            change((current) => ({
              ...current,
              file: withExample(current.file, name, (value ?? null) as Value),
            }))
          }
        />
        {kept ? (
          <div>
            <Button
              variant="ghost"
              size="sm"
              icon={RotateCcw}
              onClick={() =>
                change((current) => {
                  const { example: _, ...rest } = current.file
                  return { ...current, file: rest }
                })
              }
            >
              {t("editor.exampleReset")}
            </Button>
          </div>
        ) : null}
      </div>
    </Disclosure>
  )
}
