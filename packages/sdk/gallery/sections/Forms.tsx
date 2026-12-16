import { useMemo, useState } from "react"
import {
  type CheckResultLike,
  ConnectionTest,
  Field,
  type FieldDescriptor,
  Form,
  FormActionBar,
  FormSection,
  Input,
  ListField,
  PathField,
  type PathVerdict,
  SchemaFields,
  type SecretBinding,
  SecretField,
  type SecretStatusLike,
  Section,
  Switch,
} from "../../src/ui/index.ts"
import { useT } from "../../src/ui/internal/i18n.tsx"
import { MoreGalleryMessages } from "./messages.ts"
import { browseSample } from "./samples.ts"

const NOW = Date.now()

/** Form, Field, FormSection, FormActionBar, ListField, PathField, SecretField, ConnectionTest. */
export const FormsSection = () => {
  const t = useT(MoreGalleryMessages)
  const [host, setHost] = useState("http://forge.example.com")
  const [branches, setBranches] = useState<ReadonlyArray<string>>(["main", "develop"])
  const [folder, setFolder] = useState("~/code/")
  const [notify, setNotify] = useState(true)
  const [token, setToken] = useState<SecretStatusLike>({
    set: true,
    hint: "4f2a",
    updatedAt: NOW - 3 * 86_400_000,
  })
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<CheckResultLike | null>(null)
  const browse = useMemo(() => browseSample({ git: t("gitRepo"), added: t("alreadyAdded") }), [t])
  const validateFolder = useMemo(
    () =>
      async (path: string): Promise<PathVerdict | null> =>
        path.startsWith("~/code/scratch")
          ? { tone: "info", message: t("plainFolder") }
          : path.startsWith("~/nowhere")
            ? { tone: "danger", message: t("notFolder") }
            : null,
    [t],
  )
  return (
    <Section title={t("forms")}>
      <div className="grid gap-10 xl:grid-cols-[minmax(0,640px)_minmax(0,1fr)]">
        <Form onSubmit={() => {}} aria-label={t("connection")}>
          <FormSection
            id="gallery-connection"
            title={t("connection")}
            description={t("connectionHelp")}
            help="#/docs/forge"
            status="pending"
          >
            <Field
              label={t("host")}
              help={t("hostHelp")}
              error={host.startsWith("https://") ? undefined : t("hostError")}
              required
            >
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  value={host}
                  onChange={(event) => setHost(event.target.value)}
                  className="[&_input]:font-mono"
                />
              )}
            </Field>
            <Field label={t("token")} help={t("tokenHelp")} warning={t("warning")}>
              {(ids) => (
                <SecretField
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  status={token}
                  onSave={async (value) => {
                    await new Promise((resolve) => setTimeout(resolve, 600))
                    setToken({ set: true, hint: value.slice(-4), updatedAt: Date.now() })
                  }}
                  onClear={async () => setToken({ set: false, hint: null, updatedAt: null })}
                />
              )}
            </Field>
            <Field label={t("token")} help={t("tokenHelp")}>
              {(ids) => (
                <SecretField
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  status={{ set: false, hint: null, updatedAt: null }}
                  onSave={async () => {
                    await new Promise((_, reject) =>
                      setTimeout(() => reject(new Error("refused")), 600),
                    )
                  }}
                  onClear={async () => {}}
                />
              )}
            </Field>
            <ConnectionTest
              result={result}
              pending={testing}
              dirty={!host.startsWith("https://")}
              onRun={() => {
                setTesting(true)
                setTimeout(() => {
                  setTesting(false)
                  setResult({
                    ok: true,
                    summary: t("partialSummary"),
                    facts: [
                      { label: t("account"), value: t("accountValue"), tone: "ok" },
                      {
                        label: t("scopes"),
                        value: `read_api · ${t("missingScope")}`,
                        tone: "warn",
                      },
                    ],
                    checkedAt: Date.now(),
                  })
                }, 900)
              }}
            />
          </FormSection>
          <FormSection id="gallery-workspace" title={t("folder")} status="done" variant="card">
            <Field
              label={t("branches")}
              help={t("branchesHelp")}
              source={<span className="text-caption text-tertiary">{t("fromMr")}</span>}
            >
              {(ids) => (
                <ListField
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  value={branches}
                  onChange={setBranches}
                  mono
                  placeholder={t("branchPlaceholder")}
                  validate={(item) => (item.includes(" ") ? t("branchRefused") : null)}
                />
              )}
            </Field>
            <Field label={t("folder")}>
              {(ids) => (
                <PathField
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  value={folder}
                  onChange={setFolder}
                  browse={browse}
                  validate={validateFolder}
                  placeholder={t("folderPlaceholder")}
                  defaultOpen
                />
              )}
            </Field>
            <Field label={t("notify")} help={t("notifyInline")} layout="inline">
              {(ids) => (
                <Switch
                  id={ids.id}
                  checked={notify}
                  onChange={setNotify}
                  label={t("notify")}
                  labelHidden
                />
              )}
            </Field>
          </FormSection>
          <FormActionBar dirty onSave={() => {}} onDiscard={() => {}} />
        </Form>
        <div className="flex min-w-0 flex-col gap-8">
          <FormSection id="gallery-tests" title={t("tests")}>
            <ConnectionTest
              result={{
                ok: true,
                summary: t("okSummary"),
                facts: [
                  { label: t("account"), value: t("accountValue"), tone: "ok" },
                  { label: t("rateLimit"), value: "1 980 / 2 000", tone: "neutral" },
                ],
                checkedAt: NOW - 5_000,
              }}
              pending={false}
              onRun={() => {}}
            />
            <ConnectionTest
              result={{
                ok: false,
                summary: t("failedSummary"),
                facts: [{ label: t("answer"), value: t("status401"), tone: "danger" }],
                checkedAt: NOW - 60_000,
              }}
              pending={false}
              dirty
              onRun={() => {}}
            />
          </FormSection>
          <SchemaDemo />
        </div>
      </div>
    </Section>
  )
}

const SchemaDemo = () => {
  const t = useT(MoreGalleryMessages)
  const [values, setValues] = useState<Readonly<Record<string, unknown>>>({
    name: "",
    labels: ["bug"],
    timeout: 30,
    notifyDone: true,
    mode: "review",
  })
  const secrets: SecretBinding = {
    status: () => ({ set: true, hint: "9c1e", updatedAt: NOW - 86_400_000 }),
    save: async () => {},
    clear: async () => {},
  }
  const fields: ReadonlyArray<FieldDescriptor> = [
    {
      kind: "text",
      name: "name",
      label: { literal: t("nameLabel") },
      required: true,
      placeholder: t("namePlaceholder"),
    },
    { kind: "list", name: "labels", label: t("labelsLabel"), item: "text", required: false },
    {
      kind: "pick",
      name: "mode",
      label: t("mode"),
      required: true,
      many: false,
      options: [
        { value: "review", label: t("modeReview") },
        { value: "fix", label: t("modeFix") },
      ],
    },
    {
      kind: "toggle",
      name: "notifyDone",
      label: t("notifyDone"),
      help: t("notifyDoneHelp"),
      required: false,
    },
    {
      kind: "multiline",
      name: "failedJobs",
      label: t("failedJobs"),
      required: false,
      state: "reading",
      source: t("jobsSource"),
      trust: "team",
      group: t("general"),
    },
    {
      kind: "text",
      name: "description",
      label: t("description"),
      required: false,
      state: "failed",
      group: t("general"),
    },
    { kind: "secret", name: "token", label: t("token"), required: true, group: t("general") },
    {
      kind: "number",
      name: "timeout",
      label: t("timeout"),
      unit: t("seconds"),
      min: 5,
      max: 600,
      required: false,
      group: t("general"),
      advanced: true,
    },
  ]
  return (
    <FormSection id="gallery-schema" title={t("schema")}>
      <SchemaFields
        fields={fields}
        values={values}
        onChange={(name, value) => setValues((current) => ({ ...current, [name]: value }))}
        issues={values.name === "" ? { name: t("nameMissing") } : {}}
        secrets={secrets}
      />
    </FormSection>
  )
}
