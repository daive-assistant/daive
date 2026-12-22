import { createLucideIcon } from "lucide-react"

/**
 * What shows that something works: the "D" of Daive's mark (`BrandMark`) lying on its round side,
 * its face up. An icon like any other, still by itself; `animate-rock` rolls it from side to side
 * and makes it blink (`theme.css`). The round side is centered on the icon's own center, with an
 * outer radius of 9.25 of its 24 units: the roll is computed from it.
 */
export const DaiveLoader = createLucideIcon("daive-loader", [
  ["path", { d: "M3.75 6h16.5v6a8.25 8.25 0 0 1-16.5 0z", key: "d" }],
  ["path", { d: "M9.5 9.5v1.5M14.5 9.5v1.5", className: "daive-loader-eyes", key: "eyes" }],
  ["path", { d: "M9.25 14.5q2.75 2.25 5.5 0", key: "mouth" }],
])
