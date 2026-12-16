/**
 * Charts for the answer of a query grouped by one or two keys: bars, lines and areas, a donut,
 * their legend. No chart library: the SVG and its arithmetic are ours. They fill the
 * box their parent gives them, follow both themes through the `chart-1`…`chart-6` tokens, never
 * tell a series by colour alone, and let the keyboard read every value.
 */
export { BarChart, type BarChartProps } from "./BarChart.tsx"
export type { CartesianChartProps, ChartPoint, ChartSeries } from "./Cartesian.tsx"
export {
  type ChartKeyMark,
  ChartLegend,
  type ChartLegendItem,
  type ChartLegendProps,
  SeriesKey,
  type SeriesKeyProps,
} from "./ChartLegend.tsx"
export { DonutChart, type DonutChartProps, type DonutSlice } from "./DonutChart.tsx"
export { LineChart, type LineChartProps } from "./LineChart.tsx"
export {
  CHART_COLORS,
  chartSeriesStyle,
  type MarkerShape,
  markerPath,
  type SeriesStyle,
} from "./marks.ts"
export {
  type Arc as ChartArc,
  allIntegers,
  arcPath,
  areaPath,
  type Band as ChartBand,
  type BarEnd,
  type BarSlots,
  bandScale,
  barPath,
  barSlots,
  donutArcs,
  estimateTextWidth,
  fitLabel,
  foldSlices,
  hasValues,
  type Interval as ChartInterval,
  labelShown,
  labelStride,
  linearScale,
  linePath,
  niceStep,
  niceTicks,
  type PlotPoint,
  type Segment as ChartSegment,
  stackEnds,
  stackValues,
  type Ticks as ChartTicks,
  tickNumberFormat,
  valueExtent,
} from "./scale.ts"
