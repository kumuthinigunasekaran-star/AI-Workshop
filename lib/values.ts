// A real quote does not prove the LLM read it correctly, so dates and amounts are re-read from the
// quote by code. Anything that cannot be re-read is treated as unconfirmed.

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const DAY = "(\\d{1,2})(?:\\s*(?:st|nd|rd|th))?";

const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const monthNumber = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/** Every full date (with a four digit year) written in the text. Numeric dates are day first. */
export function datesIn(text: string): string[] {
  const found: string[] = [];
  const each = (pattern: string, read: (m: RegExpMatchArray) => string) => {
    for (const m of text.matchAll(new RegExp(pattern, "gi"))) found.push(read(m));
  };
  each("\\b(\\d{4})-(\\d{2})-(\\d{2})\\b", (m) => iso(+m[1], +m[2], +m[3]));
  each("\\b(\\d{1,2})[./-](\\d{1,2})[./-](\\d{4})\\b", (m) => iso(+m[3], +m[2], +m[1]));
  each(`\\b${DAY}(?:\\s+of)?[\\s-]*${MONTH}[\\s,-]*(\\d{4})\\b`, (m) => iso(+m[3], monthNumber(m[2]), +m[1]));
  each(`\\b${MONTH}[\\s-]*${DAY}[\\s,-]+(\\d{4})\\b`, (m) => iso(+m[3], monthNumber(m[1]), +m[2]));
  return found;
}

/** A quote may give the opening date too, so the deadline has to be the latest date in it. */
export function dateMatchesQuote(date: string, quote: string): boolean {
  return datesIn(quote).sort().at(-1) === date;
}

const UNITS: Record<string, number> = { lakh: 100_000, lac: 100_000, lpa: 100_000, crore: 10_000_000 };

/** Rupee amounts written in figures: "Rs 2,50,000", "2.5 lakh", "₹8 LPA", "250000". */
export function amountsIn(text: string): number[] {
  const pattern = /(₹|\brs\.?|\binr)?\s*(\d[\d,]*(?:\.\d+)?)(?:\s*(lakh|lac|lpa|crore))?/gi;
  const found: number[] = [];
  for (const [, currency, digits, unit] of text.matchAll(pattern)) {
    const n = Number(digits.replace(/,/g, "")) * (unit ? UNITS[unit.toLowerCase()] : 1);
    // A bare small number, or a year, is not an amount of money.
    const isYear = !currency && !unit && /^(19|20)\d\d$/.test(digits);
    if (currency || unit || (n >= 10_000 && !isYear)) found.push(Math.round(n));
  }
  return found;
}

/**
 * True only when the quote states this one annual figure. Monthly limits and quotes giving several
 * limits (such as one per category) cannot be confirmed.
 */
export function incomeMatchesQuote(value: number, quote: string): boolean {
  if (/per month|a month|monthly|\/\s*month|p\.m\./i.test(quote)) return false;
  const amounts = new Set(amountsIn(quote));
  return amounts.size === 1 && amounts.has(value);
}
