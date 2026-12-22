// What a plugin that picks an action (`ActionField`) reads to offer it and to fix its inputs. The
// functions are pure and live with the contracts, which the core's models may import (a model
// never imports `@daive/sdk/web`); this entry gives them to the plugins' web side.

export {
  type ActionValue,
  type FixedControl,
  fixedControlOf,
  type InputOrigin,
  inputOriginOf,
  launchableOf,
  offeredLaunchables,
  startValueOf,
  unfitInputs,
  withInput,
  withoutInput,
  withSubject,
} from "../contracts/index.ts"
