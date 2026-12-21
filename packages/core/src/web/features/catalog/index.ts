/**
 * Actions and targets: the widgets the host gives plugins (`Host.ActionsMenu`, `NextStepButton`,
 * `TargetChip`, `TargetLinks`, `launch`, `LaunchButton`), the one launch dialog the shell mounts
 * (`LaunchHost`), and what other features and the palette read of the catalog. The catalog has no
 * page of its own: its widgets live on other pages.
 */

export { ActionsMenu } from "./components/ActionsMenu.tsx"
export { LaunchButton } from "./components/LaunchButton.tsx"
export { LaunchCard, MyLaunchCard } from "./components/LaunchCard.tsx"
export { LaunchHost } from "./components/LaunchDialog.tsx"
export { NextStepButton } from "./components/NextStepButton.tsx"
export {
  type SubjectLook,
  SubjectTile,
  useKindLook,
  useSubjectLook,
} from "./components/SubjectLook.tsx"
export { TargetChip } from "./components/TargetChip.tsx"
export { TargetLinks } from "./components/TargetLinks.tsx"
export { TargetName } from "./components/TargetName.tsx"
export { parsedTargetsAtom } from "./data/catalog.ts"
export { closeLaunch, launch, newSession } from "./data/launchStore.ts"
export {
  useMenuContext,
  useTargets,
  useWatchedTargets,
  watchedTargetsOf,
} from "./data/useCatalog.ts"
export { CatalogWebMessages } from "./messages.ts"
export {
  checkoutText,
  kindLabelOf,
  needTexts,
  openingOf,
  paletteLaunchables,
  type TargetOpening,
} from "./model/launchModel.ts"
export { blockedNextStep, needsWorkspace, sharedReasons } from "./model/menuModel.ts"
