// A plugin's entry whose import never settles: its module waits, at its top level, for what never
// comes.
await new Promise<never>(() => {})

export default {}
