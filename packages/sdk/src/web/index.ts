/**
 * What a plugin's web side is written against (`@daive/sdk/web`): how it declares its pages and
 * its contributions (`defineWebPlugin`), the clients of its RPCs and of the core's, the atoms of
 * what the core follows live, the routes, the host components the app gives (`SessionLink`,
 * `ActionsMenu`, `TargetChip`…), the page context, the frame of a list of targets and the
 * editors every action editor shares (its bindings, its output, its tools, its recommended
 * button). The building blocks of a page come from `@daive/sdk/ui`.
 */

export * from "./ActionField.tsx"
export * from "./AloneSwitch.tsx"
export * from "./AuthorPanel.tsx"
export * from "./access.ts"
export * from "./actionInputs.ts"
export * from "./attention.ts"
export * from "./automations.ts"
export {
  BindingsEditor,
  type BindingsEditorProps,
  RecommendedStages,
  type RecommendedStagesProps,
  useTargetKindIcon,
} from "./BindingsEditor.tsx"
export * from "./ButtonLookField.tsx"
export * from "./CustomFilters.tsx"
export * from "./catalog.ts"
export * from "./client.ts"
export * from "./clock/Countdown.tsx"
export * from "./clock/clock.ts"
export * from "./clock/LateField.tsx"
export * from "./clock/WhenField.tsx"
export * from "./clock/whenModel.ts"
export * from "./core.ts"
export * from "./Drafts.tsx"
export * from "./DryRunsTab.tsx"
export * from "./dryRuns.ts"
export * from "./EventConditions.tsx"
export * from "./eventGroups.ts"
export * from "./events.ts"
export * from "./eventWhere.ts"
export * from "./eventWords.ts"
export * from "./FieldRows.tsx"
export * from "./FieldsInput.tsx"
export * from "./FilterDialog.tsx"
export * from "./GatherFields.tsx"
export * from "./GoLiveDialog.tsx"
export * from "./gather.ts"
export * from "./holdReason.ts"
export * from "./host.tsx"
export * from "./InMenusSwitch.tsx"
export * from "./inputFields.ts"
export * from "./keep.ts"
export * from "./linking.ts"
export * from "./loadable.tsx"
export * from "./messages.ts"
export * from "./NamedTypes.tsx"
export * from "./newDraft.ts"
export * from "./newSession.ts"
export * from "./OfferAloneSwitch.tsx"
export * from "./OutputEditor.tsx"
export * from "./OutputView.tsx"
export * from "./output.ts"
export * from "./overlays.ts"
export * from "./pageContext.ts"
export * from "./plugin.ts"
export * from "./pluginName.ts"
export * from "./ReceiptMark.tsx"
export * from "./RunBadges.tsx"
export * from "./RunTileView.tsx"
export * from "./relations.tsx"
export * from "./requests.ts"
export * from "./routeQuery.ts"
export * from "./router.tsx"
export * from "./routing.ts"
export * from "./runLook.ts"
export * from "./runs.ts"
export * from "./SchemaEditor.tsx"
export * from "./SessionDock.tsx"
export * from "./SessionToolsPicker.tsx"
export * from "./SightChanges.tsx"
export * from "./SightView.tsx"
export * from "./SpecsEditor.tsx"
export * from "./StateMark.tsx"
export * from "./saveQueue.ts"
export * from "./seen.tsx"
export * from "./sessions.ts"
export * from "./shell.ts"
export * from "./showing.ts"
export * from "./slots.tsx"
export * from "./sources.ts"
export {
  type Entry,
  freeName,
  type NameProblem,
  nameProblem,
  printType,
  readValue,
  typedName,
  withType,
} from "./specs.ts"
export * from "./stillFilled.ts"
export * from "./subjectLook.ts"
export * from "./syncLine.ts"
export * from "./TargetListFrame.tsx"
export { TypeEditor } from "./TypeFields.tsx"
export * from "./targetList.ts"
export * from "./tellSession.ts"
export * from "./typeWords.ts"
export * from "./unread.ts"
export * from "./usePageContext.tsx"
export {
  requestSecretUseAtom,
  testBridgeAtom,
  useVault,
  VaultButton,
  type VaultButtonProps,
  vaultAtom,
} from "./vault.tsx"
export * from "./WorkRow.tsx"
export { WorkspacesField, type WorkspacesFieldProps } from "./WorkspacesField.tsx"
export * from "./WorkTree.tsx"
export * from "./watch.ts"
export * from "./work.ts"
export * from "./workLook.ts"
export * from "./workTreeModel.ts"
