import { conversation, step } from "@daive/sdk/sandbox"

/** `src/billing/invoice.ts` as the first turn writes it: line 11 rounds with VAT inline. */
const INVOICE = [
  "export interface Line {",
  "  readonly unitPrice: number",
  "  readonly quantity: number",
  "}",
  "",
  "export const vatOf = (country: string): number => (country === 'FR' ? 0.2 : 0.21)",
  "",
  "/** The total of an invoice, VAT included, in cents. */",
  "export const total = (lines: ReadonlyArray<Line>): number => {",
  "  const net = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)",
  "  const cents = Math.round(net * (1 + 0.2))",
  "  return cents",
  "}",
]

const TEST = [
  "import { expect, test } from 'vitest'",
  "import { total } from './invoice'",
  "",
  "test('rounds once, after VAT', () => {",
  "  expect(total([{ unitPrice: 0.333, quantity: 3 }])).toBe(1)",
  "})",
]

const API = [
  "import { total } from '../billing/invoice'",
  "",
  "export const invoiceOf = (invoice: { lines: [] }) => ({",
  "  amount: total(invoice.lines),",
  "})",
]

const file = (lines: ReadonlyArray<string>) => `${lines.join("\n")}\n`

/**
 * The loop of a review, in the session's folder: the first turn writes the invoice, its test and
 * the API that uses it; the second rewrites line 11 of the invoice alone, and answers each of
 * three notes (`#1: done`, `#2: done`, `#3: not done`): "Since my last look" then shows the second
 * turn only, and the verdicts show that Claude says done of a file it did not touch.
 */
export const reviewLoop = conversation("review-loop", {
  turns: [
    [
      step.say("I write the invoice, its test and the API."),
      step.writeFile("src/billing/invoice.ts", file(INVOICE)),
      step.writeFile("src/billing/invoice.test.ts", file(TEST)),
      step.writeFile("src/api/invoices.ts", file(API)),
      step.say("Done."),
    ],
    [
      step.writeFile(
        "src/billing/invoice.ts",
        file(
          INVOICE.map((line, index) =>
            index === 10 ? "  const cents = Math.round(net * (1 + vatOf('FR')))" : line,
          ),
        ),
      ),
      step.say(
        "I take VAT per country now.\n\n#1: done\n#2: done\n#3: not done — the API is public",
      ),
    ],
  ],
})
