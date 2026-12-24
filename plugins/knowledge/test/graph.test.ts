import { Effect } from "effect"
import { graphScenarios } from "./fixtures/graphScenarios.ts"
import { memoryNeo4j } from "./fixtures/memoryNeo4j.ts"

graphScenarios("the graph, in memory", () =>
  Effect.sync(() => {
    const { neo4j, hand } = memoryNeo4j()
    return {
      neo4j,
      hand,
      said: {
        once: "Retries charge the card twice",
        again: "Retries bill two times",
        other: "Deploys are slow",
      },
    }
  }),
)
