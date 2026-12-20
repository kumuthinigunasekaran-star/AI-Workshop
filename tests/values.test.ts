import { describe, expect, it } from "vitest";
import { verify } from "@/lib/extract";
import { matchOne } from "@/lib/match";
import { dateMatchesQuote, datesIn, incomeMatchesQuote } from "@/lib/values";
import { extraction, student } from "./fixtures";

describe("dates in quotes", () => {
  it.each([
    "2026-11-30", "30/11/2026", "30-11-2026", "30.11.2026", "30 November 2026", "30th Nov, 2026",
    "30-Nov-2026", "30th of November 2026", "November 30, 2026", "Nov 30th 2026",
  ])("reads %s", (written) => expect(datesIn(`Last date: ${written}.`)).toEqual(["2026-11-30"]));

  it("takes the closing date of a range and rejects other dates", () => {
    const quote = "Apply from 1 September 2026 to 30 November 2026";
    expect(dateMatchesQuote("2026-11-30", quote)).toBe(true);
    expect(dateMatchesQuote("2026-09-01", quote)).toBe(false);
    expect(dateMatchesQuote("2027-11-30", quote)).toBe(false);
    expect(dateMatchesQuote("2026-11-30", "Last date 30 November")).toBe(false);
  });
});

describe("income in quotes", () => {
  it.each([
    [250000, "Income must not exceed Rs 2,50,000 a year"],
    [250000, "below ₹2.5 lakh per annum"],
    [800000, "not more than 8 lakhs"],
    [800000, "Family income up to 8 LPA for 2026-27"],
    [100000, "below Rs.100000 in 2026"],
  ])("accepts %i from %s", (value, quote) => expect(incomeMatchesQuote(value, quote)).toBe(true));

  it.each([
    [1000000, "Family income must be below Rs 1,00,000 a year"],
    [250000, "Rs 2,50,000 for SC and Rs 1,00,000 for others"],
    [20000, "below Rs 20,000 per month"],
    [200000, "below two lakh rupees"],
  ])("rejects %i from %s", (value, quote) => expect(incomeMatchesQuote(value, quote)).toBe(false));
});

describe("matching with unconfirmed values", () => {
  const text = "Family income must be below Rs 1,00,000 a year. Last date 30 November 2026.";
  const rules = verify(
    extraction({
      conditions: { max_family_income: { value: 1000000, quote: "below Rs 1,00,000 a year" } },
      deadline: { date: "2027-11-30", quote: "Last date 30 November 2026" },
    }),
    text,
  );
  const result = matchOne(student, { url: "https://tn.gov.in/x", rules }, new Date("2026-12-20T06:00:00Z"));

  it("does not report a wrong deadline as open", () => {
    expect(result).toMatchObject({ status: "unknown", deadline: null });
  });

  it("does not pass a wrong income limit, and shows the page's words", () => {
    expect(result?.reasons).toEqual([]);
    expect(result?.checks).toEqual(['Family income: the page says "below Rs 1,00,000 a year"']);
  });
});
