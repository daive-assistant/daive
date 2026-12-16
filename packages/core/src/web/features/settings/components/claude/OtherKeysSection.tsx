import { useT } from "@daive/sdk/i18n/react"
import {
  Button,
  ConfirmDialog,
  EmptyState,
  IconButton,
  InlineStatus,
  PreferenceCard,
  PreferenceRow,
  Switch,
} from "@daive/sdk/ui"
import { Braces, FileBraces, Trash } from "lucide-react"
import { useState } from "react"
import { otherKeysOf, otherValueOf } from "../../model/claudeCatalog.ts"
import { ClaudeWebMessages } from "./messages.ts"
import { type Saved, useImmediatePatch } from "./useClaudeSave.ts"

/** A key the tab has no row for: a switch for a yes or no, else its value or its size. */
const OtherRow = ({
  saved,
  name,
  onJson,
}: {
  readonly saved: Saved
  readonly name: string
  readonly onJson: () => void
}) => {
  const t = useT(ClaudeWebMessages)
  const { state, send } = useImmediatePatch(saved)
  const [removing, setRemoving] = useState(false)
  const value = otherValueOf(saved.document[name])
  const shown =
    value._tag === "boolean" ? (
      <Switch
        label={name}
        labelHidden
        checked={value.value}
        onChange={(checked) => void send({ [name]: checked })}
      />
    ) : value._tag === "text" || value._tag === "number" ? (
      <code
        className="max-w-72 truncate rounded-md bg-sunken px-2 py-1 font-mono text-mono-sm text-primary"
        title={String(value.value)}
      >
        {String(value.value)}
      </code>
    ) : (
      <span className="text-small text-secondary">
        {value._tag === "list"
          ? t("otherItems", { n: value.count })
          : value._tag === "object"
            ? t("otherKeys", { n: value.count })
            : t("otherNull")}
      </span>
    )
  return (
    <PreferenceRow
      title={<span className="font-mono text-mono-sm">{name}</span>}
      control={
        <div className="flex items-center gap-2">
          <InlineStatus state={state} />
          {shown}
          {value._tag === "boolean" ? null : (
            <IconButton icon={FileBraces} size="sm" label={t("otherEditJson")} onClick={onJson} />
          )}
          <IconButton
            icon={Trash}
            size="sm"
            label={t("otherRemove", { key: name })}
            onClick={() => setRemoving(true)}
          />
          <ConfirmDialog
            open={removing}
            onOpenChange={setRemoving}
            tone="danger"
            title={t("otherRemoveTitle", { key: name })}
            body={t("otherRemoveBody")}
            confirmLabel={t("hookRemoveConfirm")}
            onConfirm={async () => {
              await send({ [name]: null })
            }}
          />
        </div>
      }
    />
  )
}

/** The keys of the file no other section shows, so that none of them is out of sight. */
export const OtherKeysSection = ({
  saved,
  onJson,
}: {
  readonly saved: Saved
  readonly onJson: () => void
}) => {
  const t = useT(ClaudeWebMessages)
  const keys = otherKeysOf(saved.document)
  if (keys.length === 0)
    return (
      <EmptyState
        framed
        size="section"
        icon={Braces}
        description={t("otherEmpty")}
        secondary={
          <Button variant="ghost" icon={FileBraces} onClick={onJson}>
            {t("sec_json")}
          </Button>
        }
      />
    )
  return (
    <PreferenceCard>
      {keys.map((name) => (
        <OtherRow key={name} saved={saved} name={name} onJson={onJson} />
      ))}
    </PreferenceCard>
  )
}
