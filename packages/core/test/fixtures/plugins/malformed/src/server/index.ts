import { Layer } from "effect"

/** Not checked by `defineServerPlugin`: its notices are no list of kinds, so it cannot be loaded. */
export default { id: "malformed", layer: Layer.empty, notices: [{ kind: 3 }] }
