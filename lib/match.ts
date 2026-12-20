import { deadlineStatus, todayInIndia, type DeadlineStatus } from "./deadline";
import type { Rules } from "./extract";
import { isTrustedUrl } from "./sources";
import type { Student } from "./students";

export type Verdict = "pass" | "fail" | "unknown";
export type CachedRules = { url: string; rules: Rules; fetchedAt?: Date };
export type Result = {
  name: string;
  provider: string;
  amount: string | null;
  deadline: string | null;
  status: DeadlineStatus;
  reasons: string[];
  checks: string[];
  source: string;
  applyLink: string | null;
  /** The day, in India, that the source page was read. */
  readOn: string | null;
};

const clean = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const verdict = (ok: boolean): Verdict => (ok ? "pass" : "fail");

export function toBool(v: unknown): boolean | null {
  if (typeof v === "boolean") return v;
  const s = clean(v);
  if (["yes", "y", "true", "1"].includes(s)) return true;
  if (["no", "n", "false", "0"].includes(s)) return false;
  return null;
}

export function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const m = String(v ?? "")
    .toLowerCase()
    .replace(/rs\.?|inr|[,₹%\s]/g, "")
    .match(/^(\d+(?:\.\d+)?)(lakhs?|lpa)?$/);
  return m ? Number(m[1]) * (m[2] ? 100_000 : 1) : null;
}

const YEARS: Record<string, number> = {
  "1": 1, "1st": 1, i: 1, first: 1, "2": 2, "2nd": 2, ii: 2, second: 2,
  "3": 3, "3rd": 3, iii: 3, third: 3, "4": 4, "4th": 4, iv: 4, fourth: 4, final: 4,
};
export const toYear = (v: unknown): number | null => YEARS[clean(v).replace(/year|yr/g, "")] ?? null;

const CATEGORY_ALIASES: Record<string, string> = {
  general: "oc", opencategory: "oc", oc: "oc", sc: "sc", scheduledcaste: "sc", scheduledcastes: "sc",
  sca: "sca", scarunthathiyar: "sca", st: "st", scheduledtribe: "st", scheduledtribes: "st",
  bc: "bc", backwardclass: "bc", backwardclasses: "bc", bcm: "bcm", bcmuslim: "bcm",
  mbc: "mbc", mostbackwardclass: "mbc", mostbackwardclasses: "mbc", mbcdnc: "mbc", dnc: "dnc",
  denotifiedcommunities: "dnc", obc: "obc", otherbackwardclass: "obc", otherbackwardclasses: "obc", ews: "ews",
};
const BACKWARD = ["bc", "bcm", "mbc", "dnc"];

function matchCategory(student: unknown, allowed: string[]): Verdict {
  const mine = CATEGORY_ALIASES[clean(student)];
  if (!mine) return "unknown";
  const list = allowed.map((a) => CATEGORY_ALIASES[clean(a)] ?? "?");
  // SCA is a sub-category of SC, and BCM of BC.
  if (list.includes(mine) || (mine === "sca" && list.includes("sc")) || (mine === "bcm" && list.includes("bc"))) {
    return "pass";
  }
  // State BC/MBC lists do not map exactly onto the central OBC list, and EWS depends on a certificate.
  if (mine === "dnc" && list.includes("mbc")) return "unknown";
  if (BACKWARD.includes(mine) && list.includes("obc")) return "unknown";
  if (mine === "obc" && list.some((c) => BACKWARD.includes(c))) return "unknown";
  if (mine === "oc" && list.includes("ews")) return "unknown";
  // Something we do not recognise (such as "Minority") may include this student.
  return list.includes("?") ? "unknown" : "fail";
}

const DEPARTMENTS: [string, RegExp][] = [
  ["cse", /^(cse|cs|computerscience.*|computerengineering)$/],
  ["it", /^(it|informationtechnology)$/],
  ["ece", /^(ece|electronicsandcommunication.*|electronicscommunication.*)$/],
  ["eee", /^(eee|electricalandelectronics.*|electricalengineering|electrical)$/],
  ["mech", /^(mech|mechanical.*)$/],
  ["civil", /^(civil|civilengineering)$/],
  ["aids", /^(aids|aiandds|ai.*datascience|artificialintelligence.*)$/],
];
const department = (v: unknown) => DEPARTMENTS.find(([, re]) => re.test(clean(v)))?.[0] ?? null;
const ANY_ENGINEERING =
  /^(any|all|allcourses|anycourse|engineering|be|btech|bebtech|(be|btech|bebtech)degree|(undergraduate|ug)(courses?|degree)?|(professional|technical)(courses?|degree|education)?|(undergraduate)?engineering(courses?|degree|students)?)$/;
const NON_ENGINEERING = /^(mbbs|bds|medical|medicine|nursing|law|llb|arts|commerce|bcom|mba|mca|polytechnic|diploma|iti|school)/;

function matchCourse(student: Student, allowed: string[]): Verdict {
  const names = allowed.map(clean);
  if (names.some((n) => ANY_ENGINEERING.test(n))) return "pass";
  const mine = department(student.department);
  if (mine && allowed.some((a) => department(a) === mine)) return "pass";
  if (names.some((n) => n && (n === clean(student.department) || n === clean(student.course)))) return "pass";
  // Only fail when every entry is understood: a non-engineering course, or another known department.
  const excluded = allowed.every((a) => NON_ENGINEERING.test(clean(a)) || (mine !== null && department(a) !== null));
  return excluded ? "fail" : "unknown";
}

function matchState(student: unknown, allowed: string[]): Verdict {
  const state = (v: unknown) => (clean(v) === "tn" ? "tamilnadu" : clean(v));
  const list = allowed.map(state);
  if (list.some((s) => ["india", "all", "any", "allindia", "allstates"].includes(s))) return "pass";
  const mine = state(student);
  return mine ? verdict(list.includes(mine)) : "unknown";
}

type Basis = "percentage" | "percentile" | null | undefined;
type Check = {
  label: string;
  judge: (s: Student, value: never, basis: Basis) => Verdict;
  show: (value: never, basis: Basis) => string;
};

const check = <T,>(
  label: string,
  judge: (s: Student, v: T, basis: Basis) => Verdict,
  show: (v: T, basis: Basis) => string,
): Check => ({
  label,
  judge: judge as Check["judge"],
  show: show as Check["show"],
});

const flagCheck = (label: string, field: keyof Student) =>
  check<boolean>(
    label,
    (s, v) => {
      const mine = toBool(s[field]);
      return mine === null ? "unknown" : verdict(mine === v);
    },
    (v) => (v ? "required" : "must not apply"),
  );

const atLeast = (mine: unknown, min: number, scale: number): Verdict => {
  const n = toNumber(mine);
  return n === null || min > scale ? "unknown" : verdict(n >= min);
};

const CHECKS: Record<string, Check> = {
  state: check<string[]>("State", (s, v) => matchState(s.state, v), (v) => v.join(", ")),
  courses: check<string[]>("Course", matchCourse, (v) => v.join(", ")),
  years: check<number[]>(
    "Year of study",
    (s, v) => {
      const year = toYear(s.year);
      return year === null ? "unknown" : verdict(v.includes(year));
    },
    (v) => v.join(", "),
  ),
  min_cgpa: check<number>("CGPA", (s, v) => atLeast(s.cgpa, v, 10), (v) => `at least ${v}`),
  // The record holds a percentile (a rank), which says nothing about a minimum percentage of marks.
  min_class12: check<number>(
    "Class 12 score",
    (s, v, basis) => (basis === "percentile" ? atLeast(s.class12_percentile, v, 100) : "unknown"),
    (v, basis) =>
      basis === "percentile" ? `at least ${v} percentile` : basis === "percentage" ? `at least ${v}% marks` : `at least ${v}`,
  ),
  max_family_income: check<number>(
    "Family income",
    (s, v) => {
      const income = toNumber(s.family_income);
      // A limit under 10,000 a year is almost certainly a misread unit (lakhs, or per month).
      return income === null || v < 10_000 ? "unknown" : verdict(income <= v);
    },
    (v) => `up to ₹${v.toLocaleString("en-IN")} a year`,
  ),
  categories: check<string[]>("Category", (s, v) => matchCategory(s.category, v), (v) => v.join(", ")),
  gender: check<"female" | "male">(
    "Gender",
    (s, v) => {
      const g = clean(s.gender);
      const mine = g === "f" || g === "female" ? "female" : g === "m" || g === "male" ? "male" : null;
      return mine ? verdict(mine === v) : "unknown";
    },
    (v) => `${v} students`,
  ),
  first_graduate: flagCheck("First graduate", "first_graduate"),
  govt_school: flagCheck("Government school", "govt_school"),
  disability: flagCheck("Disability", "disability"),
  orphan_or_lost_parent: flagCheck("Orphan or lost a parent", "orphan_or_lost_parent"),
  hostel: flagCheck("Hostel resident", "hostel"),
};

/** Returns null when the student is not eligible or the page cannot support a claim. */
export function matchOne(student: Student, item: CachedRules, now = new Date()): Result | null {
  const { rules, url } = item;
  if (!rules.is_scholarship || !rules.open_to_engineering || !isTrustedUrl(url)) return null;
  const mismatched = rules.mismatched ?? [];
  if (rules.verified.every((k) => k === "deadline") && !mismatched.length) return null;

  const reasons: string[] = [];
  const checks: string[] = [];
  for (const [key, c] of Object.entries(rules.conditions)) {
    if (!c) continue;
    const { label, judge, show } = CHECKS[key];
    const basis = "basis" in c ? (c.basis as Basis) : null;
    // Never repeat a figure the quote does not support; show the page's own words instead.
    const text = mismatched.includes(key)
      ? `${label}: the page says "${c.quote}"`
      : `${label}: ${show(c.value as never, basis)}`;
    const result = rules.verified.includes(key) ? judge(student, c.value as never, basis) : "unknown";
    if (result === "fail") return null;
    (result === "pass" ? reasons : checks).push(text);
  }
  for (const o of rules.other_conditions ?? []) checks.push(o.text);

  const date = rules.verified.includes("deadline") ? (rules.deadline?.date ?? null) : null;
  const status = deadlineStatus(date, now);
  const link = rules.application_link;
  return {
    name: rules.name,
    provider: rules.provider,
    amount: rules.amount ?? null,
    deadline: status === "unknown" ? null : date,
    status,
    reasons,
    checks,
    source: url,
    applyLink: link && isTrustedUrl(link) ? link : null,
    readOn: item.fetchedAt ? todayInIndia(item.fetchedAt) : null,
  };
}

/** Deadlines closer together than this are treated as the same application cycle. */
const SAME_CYCLE_MS = 180 * 24 * 3600 * 1000;

/** The quoted, valid deadline as a timestamp, or null. */
function deadlineTime({ rules }: CachedRules): number | null {
  const date = rules.verified.includes("deadline") ? rules.deadline?.date : null;
  return date && deadlineStatus(date) !== "unknown" ? Date.parse(date) : null;
}

/**
 * Picks one page among duplicates. Pages from an earlier cycle are dropped first. Of the rest, the
 * one with the most quoted conditions wins, so a thinner copy cannot show a scholarship that a
 * fuller one rules out. Ties go to the later deadline.
 */
function preferred(pages: CachedRules[]): CachedRules {
  const latest = Math.max(...pages.map((p) => deadlineTime(p) ?? -Infinity));
  const conditions = (p: CachedRules) =>
    p.rules.verified.filter((k) => k !== "deadline").length + (p.rules.mismatched?.length ?? 0);
  return pages
    .filter((p) => {
      const time = deadlineTime(p);
      return time === null || latest - time <= SAME_CYCLE_MS;
    })
    .sort(
      (a, b) =>
        conditions(b) - conditions(a) ||
        (deadlineTime(b) ?? 0) - (deadlineTime(a) ?? 0) ||
        a.url.localeCompare(b.url),
    )[0];
}

/** Duplicates (same name and provider) are merged before matching. */
export function matchAll(student: Student, items: CachedRules[], now = new Date()): Result[] {
  const groups = new Map<string, CachedRules[]>();
  for (const item of items) {
    if (!item.rules.is_scholarship || !item.rules.open_to_engineering) continue;
    const key = `${clean(item.rules.name)}|${clean(item.rules.provider)}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const best = [...groups.values()].map(preferred);
  return best
    .map((item) => matchOne(student, item, now))
    .filter((r): r is Result => r !== null)
    .sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || a.name.localeCompare(b.name));
}
