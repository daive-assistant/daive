import {
  followKey,
  SPACE_LIMITS,
  type SpaceDraft,
  SpacesMessages,
  type Text,
} from "@daive/sdk/contracts"

/** `draft` as a space keeps it: trimmed, each thing it follows once. Pure. */
export const tidied = (draft: SpaceDraft): SpaceDraft => ({
  name: draft.name.trim(),
  note: draft.note.trim(),
  follows: [...new Map(draft.follows.map((one) => [followKey(one), one])).values()],
})

/** Why no space can be made of `draft`, and of its first message when it has one. Pure. */
export const problemsOf = (draft: SpaceDraft & { readonly message?: string }): Array<Text> => {
  const { name, note, follows } = tidied(draft)
  const max = SPACE_LIMITS
  return [
    ...(name === "" ? [SpacesMessages.text("refused.name")] : []),
    ...(name.length > max.name ? [SpacesMessages.text("refused.nameLong", { max: max.name })] : []),
    ...(note.length > max.note ? [SpacesMessages.text("refused.noteLong", { max: max.note })] : []),
    ...(follows.length > max.follows
      ? [SpacesMessages.text("refused.follows", { max: max.follows })]
      : []),
    ...((draft.message ?? "").trim().length > max.message
      ? [SpacesMessages.text("refused.messageLong", { max: max.message })]
      : []),
  ]
}
