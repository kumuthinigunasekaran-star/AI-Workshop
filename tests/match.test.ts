import { describe, expect, it } from "vitest";
import { deadlineStatus } from "@/lib/deadline";
import { quoteFound, verify } from "@/lib/extract";
import { matchAll, matchOne, toNumber, toYear } from "@/lib/match";
import { trimPage } from "@/lib/search";
import { isTrustedUrl } from "@/lib/sources";
import { parseAdmissionNo } from "@/lib/students";
import { extraction, rules, student } from "./fixtures";

const now = new Date("2026-12-20T06:00:00Z");
const url = "https://www.tn.gov.in/scheme";
const run = (conditions: object, s: object = {}) =>
  matchOne({ ...student, ...s }, { url, rules: rules({ conditions }) }, now);

// [condition, required value, student field, passing value, failing value]
const cases: [string, unknown, string, unknown, unknown][] = [
  ["state", ["Tamil Nadu"], "state", "TN", "Kerala"],
  ["courses", ["Computer Science"], "department", "CSE", "Civil"],
  ["years", [2, 3], "year", "3rd Year", 1],
  ["min_cgpa", 8, "cgpa", 8, 7.9],
  ["min_class12", 80, "class12_percentile", "80%", 79],
  ["max_family_income", 250000, "family_income", "2.5 lakh", 250001],
  ["categories", ["SC", "ST"], "category", "SCA", "BC"],
  ["gender", "female", "gender", "F", "Male"],
  ["first_graduate", true, "first_graduate", "Yes", false],
  ["govt_school", true, "govt_school", true, "No"],
  ["disability", true, "disability", true, false],
  ["orphan_or_lost_parent", true, "orphan_or_lost_parent", true, false],
  ["hostel", true, "hostel", true, false],
];

describe("conditions", () => {
  it.each(cases)("%s: pass, fail and missing", (key, value, field, passing, failing) => {
    const conditions = { [key]: { value, quote: "q", basis: "percentile" } };
    expect(run(conditions, { [field]: passing })?.reasons).toHaveLength(1);
    expect(run(conditions, { [field]: failing })).toBeNull();
    expect(run(conditions, { [field]: undefined })?.checks).toHaveLength(1);
  });

  it("passes any-engineering courses and does not fail on courses it cannot read", () => {
    expect(run({ courses: { value: ["B.E./B.Tech"], quote: "q" } })?.reasons).toHaveLength(1);
    expect(run({ courses: { value: ["Circuit branches"], quote: "q" } })?.checks).toHaveLength(1);
    expect(run({ courses: { value: ["MBBS"], quote: "q" } })).toBeNull();
  });

  it("treats OBC against a state BC category, and unrecognised lists, as unknown", () => {
    for (const value of [["OBC"], ["Minority"]]) {
      expect(run({ categories: { value, quote: "q" } })?.checks).toHaveLength(1);
    }
  });

  it("lets a BCM student pass a BC rule, unless BCM is excluded", () => {
    const bcm = { category: "BC(M)" };
    expect(run({ categories: { value: ["BC", "MBC"], quote: "q" } }, bcm)?.reasons).toHaveLength(1);
    expect(run({ categories: { value: ["BC excluding BCM"], quote: "q" } }, bcm)?.checks).toHaveLength(1);
  });

  it("never compares a percentile with a marks percentage", () => {
    const s = { class12_percentile: 72 };
    const rule = (basis?: string) => ({ min_class12: { value: 75, quote: "q", basis } });
    expect(run(rule("percentile"), s)).toBeNull();
    expect(run(rule("percentage"), s)?.checks).toEqual(["Class 12 score: at least 75% marks"]);
    expect(run(rule(), s)?.checks).toHaveLength(1);
  });

  it("does not trust an implausible income limit", () => {
    expect(run({ max_family_income: { value: 2.5, quote: "q" } })?.checks).toHaveLength(1);
  });

  it("marks an unverified quote unknown instead of failing", () => {
    const r = rules({ conditions: { min_cgpa: { value: 9.9, quote: "q" }, hostel: { value: true, quote: "q" } } });
    r.verified = ["hostel"];
    expect(matchOne(student, { url, rules: r }, now)?.checks).toEqual(["CGPA: at least 9.9"]);
  });

  it("rejects pages with no conditions, non-scholarships, non-engineering and untrusted pages", () => {
    expect(run({})).toBeNull();
    const gender = { conditions: { gender: { value: "female", quote: "q" } } };
    for (const bad of [{ is_scholarship: false }, { open_to_engineering: false }]) {
      expect(matchOne(student, { url, rules: rules({ ...gender, ...bad }) }, now)).toBeNull();
    }
    expect(matchOne(student, { url: "https://evil.example/x", rules: rules(gender) }, now)).toBeNull();
  });

  it("merges duplicates using the fuller page", () => {
    const female = { value: "female", quote: "q" };
    const thin = rules({ conditions: { gender: female } });
    const full = rules({ conditions: { gender: female, min_cgpa: { value: 9.5, quote: "q" } } });
    const items = [{ url, rules: thin }, { url: url + "2", rules: full }];
    expect(matchAll(student, items, now)).toEqual([]);
    expect(matchAll({ ...student, cgpa: 9.6 }, items, now)).toHaveLength(1);
  });
});

describe("duplicates across cycles", () => {
  const female = { value: "female", quote: "q" };
  const page = (path: string, date: string | null, conditions: object) => ({
    url: url + path,
    rules: rules({ conditions, deadline: { date, quote: "q" } }),
  });
  const both = { gender: female, min_cgpa: { value: 8, quote: "q" } };

  it("prefers the current cycle over a fuller old page", () => {
    const items = [page("old", "2025-12-31", both), page("new", "2027-01-31", { gender: female })];
    expect(matchAll(student, items, now)).toMatchObject([{ status: "open", deadline: "2027-01-31" }]);
  });

  it("keeps the fuller page within one cycle", () => {
    const strict = { gender: female, min_cgpa: { value: 9.5, quote: "q" } };
    for (const date of ["2027-01-15", null]) {
      const items = [page("full", date, strict), page("thin", "2027-01-31", { gender: female })];
      expect(matchAll(student, items, now)).toEqual([]);
    }
  });
});

describe("deadlines", () => {
  it("counts the deadline day as open, by India time", () => {
    expect(deadlineStatus("2026-12-20", now)).toBe("open");
    expect(deadlineStatus("2026-12-19", now)).toBe("closed");
    expect(deadlineStatus("2026-12-20", new Date("2026-12-20T19:00:00Z"))).toBe("closed");
  });
  it("treats missing or impossible dates as unknown", () => {
    for (const d of [null, "", "31/12/2026", "2026-02-30"]) expect(deadlineStatus(d, now)).toBe("unknown");
  });
});

describe("safety helpers", () => {
  it("verifies quotes against the page", () => {
    expect(quoteFound("minimum CGPA of 8", "The **minimum CGPA**\nof 8 is needed")).toBe(true);
    expect(quoteFound("", "anything")).toBe(false);
    const e = extraction({ conditions: { gender: { value: "female", quote: "girls only" } } });
    expect(verify(e, "For boys").verified).toEqual([]);
  });
  it("checks trusted domains by hostname", () => {
    expect(isTrustedUrl("https://bcmbcmw.tn.gov.in/a")).toBe(true);
    for (const u of ["https://eviltn.gov.in", "https://tn.gov.in.evil.com", "javascript:alert(1)", "nope"]) {
      expect(isTrustedUrl(u)).toBe(false);
    }
  });
  it("accepts only plain admission numbers", () => {
    expect(parseAdmissionNo(" AB123 ")).toBe("AB123");
    for (const bad of [{ $ne: null }, 5, "", "a b", "x".repeat(40)]) expect(parseAdmissionNo(bad)).toBeNull();
  });
  it("normalises values and trims long pages", () => {
    expect(toNumber("Rs. 2,50,000")).toBe(250000);
    expect(toNumber("about two lakh")).toBeNull();
    expect(toYear("Final Year")).toBe(4);
    const long = "a".repeat(20000) + "\nLast date: 1 Jan";
    expect(trimPage(long).length).toBeLessThanOrEqual(12000);
    expect(trimPage(long)).toContain("Last date");
  });
});
