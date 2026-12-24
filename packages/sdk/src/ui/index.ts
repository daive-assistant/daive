/**
 * The UI of Daive (`@daive/sdk/ui`): its design system. It knows no app concept: no
 * Effect, no RPC, no route table. Words come in props, already translated; the few a component
 * says by itself are in `messages.ts`. Markdown is apart, in `@daive/sdk/ui/content`.
 */

export { componentsCatalogs } from "./catalogs.ts"
export {
  allIntegers,
  arcPath,
  areaPath,
  BarChart,
  type BarChartProps,
  type BarEnd,
  type BarSlots,
  bandScale,
  barPath,
  barSlots,
  type CartesianChartProps,
  CHART_COLORS,
  type ChartArc,
  type ChartBand,
  type ChartInterval,
  type ChartKeyMark,
  ChartLegend,
  type ChartLegendItem,
  type ChartLegendProps,
  type ChartPoint,
  type ChartSegment,
  type ChartSeries,
  type ChartTicks,
  chartSeriesStyle,
  DonutChart,
  type DonutChartProps,
  type DonutSlice,
  donutArcs,
  estimateTextWidth,
  fitLabel,
  foldSlices,
  hasValues,
  LineChart,
  type LineChartProps,
  labelShown,
  labelStride,
  linearScale,
  linePath,
  type MarkerShape,
  markerPath,
  niceStep,
  niceTicks,
  type PlotPoint,
  SeriesKey,
  type SeriesKeyProps,
  type SeriesStyle,
  stackEnds,
  stackValues,
  tickNumberFormat,
  valueExtent,
} from "./charts/index.ts"
export {
  type TsDiagnostic,
  TsEditor,
  type TsEditorCommand,
  type TsEditorHandle,
  type TsEditorProps,
  type TsFile,
  type TsLibrary,
} from "./code/TsEditor.tsx"
export { hasImport, importEdit, importedNames, type TextEdit } from "./code/tsImports.ts"
export { CodeBlock, type CodeBlockProps } from "./content/CodeBlock.tsx"
export { type CodeLanguage, tokenize as tokenizeCode } from "./content/codeTokens.ts"
export { DIFF_SELECT_AT_MOST, Diff, type DiffProps, type DiffRange } from "./content/Diff.tsx"
export {
  cutHunks,
  type DiffHunk,
  type DiffLine,
  type DiffSegment,
  type DiffSide,
  diffHunks,
  diffLineAt,
  diffLineCount,
  diffLineKey,
  diffStats,
  foldContext,
  parsePatch,
} from "./content/diffHunks.ts"
export { LogView, type LogViewProps } from "./content/LogView.tsx"
export {
  linesOfTokens,
  type MarkdownToken,
  type MarkdownTokenKind,
  type PlaceholderSyntax,
  tokenizeMarkdown,
} from "./content/markdownTokens.ts"
export {
  type DescribedField,
  type DescribedPart,
  type DescribedSensitivity,
  type DescribedValue,
  PageContextPort,
  type PartRegistry,
  useDescribe,
  useDescribedPart,
} from "./context/pagePart.ts"
export {
  Avatar,
  type AvatarProps,
  AvatarStack,
  type AvatarStackPerson,
  type AvatarStackProps,
  initialsOf,
} from "./data/Avatar.tsx"
export {
  DataList,
  type DataListItem,
  type DataListProps,
  KeyValue,
  type KeyValueProps,
} from "./data/DataList.tsx"
export { Duration, type DurationProps } from "./data/Duration.tsx"
export { Elapsed, type ElapsedProps } from "./data/Elapsed.tsx"
export { Highlight, type HighlightProps } from "./data/Highlight.tsx"
export { type Range, rangesOf, segmentsOf } from "./data/highlightRanges.ts"
export { JsonTree } from "./data/JsonTree.tsx"
export {
  KeyValueGrid,
  type KeyValueGridItem,
  type KeyValueGridProps,
} from "./data/KeyValueGrid.tsx"
export { KindIcon, type KindIconProps } from "./data/KindIcon.tsx"
export {
  Dot,
  List,
  type ListProps,
  MetaPart,
  type MetaPartProps,
  Row,
  type RowProps,
  type RowSort,
  type Selection,
  type SortableOptions,
} from "./data/List.tsx"
export { MiddleTruncate, type MiddleTruncateProps } from "./data/MiddleTruncate.tsx"
export { PriorityIcon, type PriorityIconProps } from "./data/PriorityIcon.tsx"
export { ProgressBar, type ProgressBarProps } from "./data/ProgressBar.tsx"
export { RelativeTime, type RelativeTimeProps } from "./data/RelativeTime.tsx"
export { SegmentedProgress, type SegmentedProgressProps } from "./data/SegmentedProgress.tsx"
export { StatCard, type StatCardProps, StatGrid } from "./data/StatCard.tsx"
export { SyncStatus, type SyncStatusProps } from "./data/SyncStatus.tsx"
export {
  keptOrder,
  type MovedTo,
  movedDown,
  movedTo,
  movedUp,
  neighboursOf,
} from "./data/sortModel.ts"
export { Table, type TableProps } from "./data/Table.tsx"
export {
  CARD_WIDTH as FLOW_CARD_WIDTH,
  cardHeight as flowCardHeight,
  type ExitRef,
  FLOW_DRAG_TYPE,
  FLOW_FRAME_HEADER,
  FLOW_FRAME_PADDING,
  FLOW_GAP,
  FlowCanvas,
  type FlowCanvasProps,
  type FlowEdge,
  type FlowExit,
  type FlowFlash,
  type FlowFrame,
  type FlowMark,
  type FlowNode,
  type FlowPickItem,
  type FlowStatus,
  flowFrameBoxes,
  flowLayout,
  foldFlowText,
  freeSpot as flowFreeSpot,
  matchingItems as matchingFlowItems,
  positionsOf as flowPositionsOf,
  spotAfter as flowSpotAfter,
  type XY,
} from "./flow/index.ts"
export {
  CodeEditor,
  type CodeEditorProps,
  type Completion,
  EditorBar,
  type EditorBarProps,
  PromptBlock,
  type PromptBlockProps,
} from "./forms/CodeEditor.tsx"
export { CodeField, type CodeFieldProps, insertAtCaret } from "./forms/CodeField.tsx"
export {
  type CheckResultLike,
  ConnectionTest,
  type ConnectionTestProps,
} from "./forms/ConnectionTest.tsx"
export { checkTone } from "./forms/connection.ts"
export {
  EventPicker,
  type EventPickerField,
  type EventPickerGroup,
  type EventPickerKind,
  type EventPickerProps,
  eventKindMatches,
  toggledEvents,
} from "./forms/EventPicker.tsx"
export { Field, type FieldIds, type FieldProps } from "./forms/Field.tsx"
export { Form, type FormProps } from "./forms/Form.tsx"
export { FormActionBar, type FormActionBarProps } from "./forms/FormActionBar.tsx"
export {
  FormSection,
  type FormSectionProps,
  type FormSectionStatus,
  issuesOf,
  mergedStatus,
  SectionStatus,
} from "./forms/FormSection.tsx"
export {
  EditorLayout,
  type EditorLayoutProps,
  IssueList,
  type IssueListProps,
  PreviewCard,
  type PreviewCardProps,
  Step,
  type StepProps,
  Steps,
  Tagline,
} from "./forms/Guided.tsx"
export { JsonField, type JsonFieldProps, type JsonProblem } from "./forms/JsonField.tsx"
export { ListField, type ListFieldProps } from "./forms/ListField.tsx"
export {
  type PathEntry,
  PathField,
  type PathFieldProps,
  type PathVerdict,
} from "./forms/PathField.tsx"
export { ReferenceField, type ReferenceFieldProps } from "./forms/ReferenceField.tsx"
export type { ReferenceGroup, ReferenceItem } from "./forms/ReferenceList.tsx"
export { RelationControl, type RelationControlProps } from "./forms/RelationControl.tsx"
export {
  filterReferenceGroups,
  insertReference,
  openReference,
  type ReferenceSegment,
  referenceSegments,
} from "./forms/references.ts"
export { SchemaFields, type SchemaFieldsProps, type SecretBinding } from "./forms/SchemaFields.tsx"
export { SecretField, type SecretFieldProps, type SecretStatusLike } from "./forms/SecretField.tsx"
export { controlOf, type FieldDescriptor, type FieldGroup, groupFields } from "./forms/schema.ts"
export {
  useWizard,
  Wizard,
  type WizardControl,
  type WizardProps,
  type WizardSection,
  type WizardStep,
} from "./forms/Wizard.tsx"
export { type ShownCap, type ShownCapInput, shownCapOf } from "./frame/shownCap.ts"
export {
  ActivityBadgeView,
  type ActivityBadgeViewProps,
  type FrameGroup,
  FrameRow,
  type FrameRowProps,
  type FrameStage,
  type FrameView,
  ShownCapNote,
  type ShownCapNoteProps,
  StageEmpty,
  type StageEmptyProps,
  StageTabs,
  type StageTabsProps,
  TargetListFrameView,
  type TargetListFrameViewProps,
  ViewTabs,
  type ViewTabsProps,
} from "./frame/TargetListFrame.tsx"
export { ViewNav, type ViewNavProps, ViewSwitcher } from "./frame/ViewNav.tsx"
export {
  drawnEdges as graphDrawnEdges,
  GRAPH_MAX_NODES,
  GraphCanvas,
  type GraphCanvasProps,
  type GraphEdge,
  GraphLegend,
  type GraphLegendItem,
  type GraphMark,
  type GraphNode,
  type GraphShape,
  graphNeighboursOf,
  graphStepToward,
  graphWithinDepth,
  isGraphOverCap,
  shownGraph as shownGraphOf,
} from "./graph/index.ts"
export { isText, type TextOrNode } from "./internal/text.tsx"
export { useMediaQuery } from "./internal/useMediaQuery.ts"
export { serverNow, setNowOffset, useNow } from "./internal/useNow.ts"
export { useReducedMotion } from "./internal/useReducedMotion.ts"
export { AsyncContent, type AsyncContentProps, Loadable } from "./layout/AsyncContent.tsx"
export { Card, type CardProps } from "./layout/Card.tsx"
export { Disclosure, type DisclosureProps } from "./layout/Disclosure.tsx"
export {
  EmptyState,
  type EmptyStateProps,
  ErrorState,
  type ErrorStateProps,
} from "./layout/EmptyState.tsx"
export {
  GroupLabel,
  type GroupLabelProps,
  InlineNotice,
  type InlineNoticeProps,
  PreferenceCard,
  PreferenceRow,
  type PreferenceRowProps,
  RefreshButton,
  SavedMark,
  UnreadChip,
} from "./layout/Notes.tsx"
export {
  Breadcrumb,
  type BreadcrumbStep,
  DocumentTitleContext,
  Page,
  PageHeader,
  type PageHeaderProps,
  PageMarkContext,
  type PageProps,
  Section,
  SectionHeader,
  type SectionHeaderProps,
  type SectionProps,
  SeeAll,
  useDocumentTitle,
} from "./layout/Page.tsx"
export { PageNotFound, type PageNotFoundProps } from "./layout/PageNotFound.tsx"
export { ScrollArea, type ScrollAreaProps } from "./layout/ScrollArea.tsx"
export { SplitPane, type SplitPaneItem, type SplitPaneProps } from "./layout/SplitPane.tsx"
export { type PaneRule, resizePane } from "./layout/split.ts"
export { WidgetCard, type WidgetCardProps } from "./layout/WidgetCard.tsx"
export { ComponentsMessages } from "./messages.ts"
export { Banner, type BannerProps } from "./overlay/Banner.tsx"
export { CaretPopover, type CaretPopoverProps, caretRect } from "./overlay/CaretPopover.tsx"
export { ConfirmDialog, type ConfirmDialogProps } from "./overlay/ConfirmDialog.tsx"
export { Dialog, type DialogProps } from "./overlay/Dialog.tsx"
export {
  InlineStatus,
  type InlineStatusProps,
  type InlineStatusState,
} from "./overlay/InlineStatus.tsx"
export {
  Menu,
  type MenuAction,
  type MenuEntry,
  type MenuFilter,
  type MenuProps,
} from "./overlay/Menu.tsx"
export { Popover, PopoverClose, type PopoverProps } from "./overlay/Popover.tsx"
export {
  isInStaysInteractive,
  STAYS_INTERACTIVE_ATTRIBUTE,
  StaysInteractive,
  type StaysInteractiveProps,
} from "./overlay/StaysInteractive.tsx"
export { Toaster, type ToasterProps } from "./overlay/Toaster.tsx"
export { Tooltip, type TooltipProps, TooltipProvider } from "./overlay/Tooltip.tsx"
export { dismissToast, type ToastInput, toast } from "./overlay/toastStore.ts"
export {
  CommandPalette,
  type CommandPaletteItem,
  type CommandPaletteProps,
  type PaletteGroup,
} from "./palette/CommandPalette.tsx"
export {
  type ShortcutEntry,
  type ShortcutGroup,
  ShortcutSheet,
  type ShortcutSheetProps,
} from "./palette/ShortcutSheet.tsx"
export {
  ACTION_ICONS,
  type ActionIcon,
  actionIconEntry,
  actionIconOf,
  DEFAULT_ACTION_ICON,
  ICON_CATEGORIES,
  type IconCategory,
  type IconName,
  type IconTexts,
  searchIcons,
} from "./primitives/actionIcons.ts"
export {
  Badge,
  type BadgeProps,
  CountBadge,
  type CountBadgeProps,
  Pill,
  StatusDot,
  type StatusDotProps,
} from "./primitives/Badge.tsx"
export { BrandMark } from "./primitives/BrandMark.tsx"
export { Button, type ButtonProps, type ButtonVariant } from "./primitives/Button.tsx"
export {
  ButtonColorPicker,
  type ButtonColorPickerProps,
} from "./primitives/ButtonColorPicker.tsx"
export {
  BUTTON_COLOR_FACE,
  BUTTON_COLOR_TINT,
  BUTTON_COLORS,
  type ButtonColor,
  type ButtonColorName,
  buttonColorEntry,
  buttonColorLook,
  buttonColorOf,
  DEFAULT_BUTTON_COLOR,
} from "./primitives/buttonColors.ts"
export { Checkbox, type CheckboxProps } from "./primitives/Checkbox.tsx"
export { Chip, type ChipProps } from "./primitives/Chip.tsx"
export {
  Combobox,
  type ComboboxMultipleProps,
  type ComboboxOption,
  type ComboboxOptions,
  type ComboboxProps,
  type ComboboxSingleProps,
} from "./primitives/Combobox.tsx"
export { CopyButton, type CopyButtonProps } from "./primitives/CopyButton.tsx"
export { CopyChip, type CopyChipProps } from "./primitives/CopyChip.tsx"
export { foldText, moveActive, rankOptions } from "./primitives/comboboxOptions.ts"
export { DaiveLoader } from "./primitives/DaiveLoader.ts"
export { DateField, type DateFieldProps } from "./primitives/DateField.tsx"
export { downloadText } from "./primitives/download.ts"
export { FilterButton, type FilterButtonProps } from "./primitives/FilterButton.tsx"
export {
  FilterMenu,
  type FilterMenuOption,
  type FilterMenuProps,
} from "./primitives/FilterMenu.tsx"
export { IconButton, type IconButtonProps } from "./primitives/IconButton.tsx"
export { IconPicker, type IconPickerProps } from "./primitives/IconPicker.tsx"
export { Input, type InputProps } from "./primitives/Input.tsx"
export { Kbd, type KbdProps, KeyCombo, type KeyComboProps } from "./primitives/Kbd.tsx"
export { OpenField, type OpenFieldProps } from "./primitives/OpenField.tsx"
export { RadioGroup, type RadioGroupProps, type RadioOption } from "./primitives/RadioGroup.tsx"
export { SearchField, type SearchFieldProps, typingInside } from "./primitives/SearchField.tsx"
export {
  SegmentedControl,
  type SegmentedControlProps,
  type SegmentedOption,
} from "./primitives/SegmentedControl.tsx"
export { Select, type SelectOption, type SelectProps } from "./primitives/Select.tsx"
export {
  ListSkeleton,
  Skeleton,
  SkeletonHeader,
  type SkeletonProps,
  SkeletonRow,
  SkeletonText,
} from "./primitives/Skeleton.tsx"
export { Spinner, type SpinnerProps } from "./primitives/Spinner.tsx"
export { StatusBadge, type StatusBadgeProps } from "./primitives/StatusBadge.tsx"
export { Switch, type SwitchProps } from "./primitives/Switch.tsx"
export { type TabItem, TabPanel, Tabs, type TabsProps } from "./primitives/Tabs.tsx"
export { Textarea, type TextareaProps } from "./primitives/Textarea.tsx"
export { TwoStepButton, type TwoStepButtonProps } from "./primitives/TwoStepButton.tsx"
export { TONE_DOT_TEXT, tintOf } from "./primitives/tones.ts"
export { WorkingEdge } from "./primitives/WorkingEdge.tsx"
export type { LucideIcon, Size, Tint, Tone } from "./types.ts"
