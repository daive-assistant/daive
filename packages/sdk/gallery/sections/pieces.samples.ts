/**
 * Sample data of the shared pieces: content written by someone else (Claude's answer), so it is
 * not translated.
 */

/** An answer Claude writes, with what is hard to cut while it is written. */
export const WRITING_ANSWER = `The test fails because two rounds share one clock.

\`\`\`sh
pnpm vitest run test/invoice.test.ts
\`\`\`

I give each round **its own clock**, set from the invoice date, so the order no longer matters.
See [the clock's notes][clock] for why a shared one drifts.

- \`rounds.ts\` builds the clocks
- \`invoice.ts\` hands each round its own

  The second file only passes it along.

| File | Lines |
| --- | --- |
| rounds.ts | 12 |
| invoice.ts | 3 |

> [!tip]
> Run the test twice: it no longer depends on the order.

\`\`\`ts
export const clockOf = (invoice: Invoice) => new Clock(invoice.date)
\`\`\`

The change is in two files, and the test passes ten times in a row.

[clock]: https://example.org/clocks
`

/** How many characters arrive at a time, and how often (ms): about Claude's pace. */
export const WRITING_STEP = 6
export const WRITING_EVERY_MS = 40
