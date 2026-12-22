import {
  type InputSpec,
  issueText,
  type Text,
  type Value,
  valueIssues,
} from "../contracts/index.ts"
import { TextView } from "../i18n/react.tsx"
import { SchemaFields } from "../ui/index.ts"
import { inputFieldsOf } from "./inputFields.ts"

/**
 * An object or a list an input is fixed to, field by field as in the launch form, each problem
 * under its field. What only its type asks for (`FixedControl` `Fields`) is drawn here.
 */
export const FieldsInput = ({
  input,
  label = input.label,
  help,
  value,
  onChange,
}: {
  readonly input: InputSpec
  readonly label?: Text | undefined
  readonly help?: Text | undefined
  /** `undefined`: nothing given, so nothing is wrong yet. */
  readonly value: Value | undefined
  readonly onChange: (value: Value) => void
}) => {
  const { help: _help, ...spec } = input
  const wrong = value === undefined ? [] : valueIssues(input.type, value)
  return (
    <SchemaFields
      fields={inputFieldsOf([{ ...spec, label, ...(help === undefined ? {} : { help }) }])}
      values={{ [input.name]: value }}
      issues={Object.fromEntries(
        wrong.map((issue) => [
          issue.at === undefined ? input.name : `${input.name}.${issue.at}`,
          <TextView key={issue.at ?? ""} text={issueText(issue)} />,
        ]),
      )}
      onChange={(_name, next) => onChange((next ?? null) as Value)}
    />
  )
}
