/**
 * The Focus mode: every space (`/focus`), and one of them (`routes.ts`): what it holds, what runs
 * on it, Buddy, and what happens live. The shell mounts what is around the page: the switch between
 * the two modes in the corner of both, the spaces as tabs, their form, and the space whose key I hold.
 */
export { ModeSwitch } from "./components/ModeSwitch.tsx"
export { SpaceFormHost } from "./components/SpaceForm.tsx"
export { SpacePeek } from "./components/SpacePeek.tsx"
export { SpaceTabs } from "./components/SpaceTabs.tsx"
export { SpacesWebMessages } from "./messages.ts"
export { FOCUS, modeOf } from "./model/mode.ts"
