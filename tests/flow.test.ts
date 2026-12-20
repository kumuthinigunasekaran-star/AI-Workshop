import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Result } from "@/lib/match";
import { fakeDb } from "./fakedb";
import { extraction, student } from "./fixtures";

let db = fakeDb();
vi.mock("@/lib/db", () => ({ getDb: async () => db }));
const sendMail = vi.fn();
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }));

const { refreshBatch, readCatalogue } = await import("@/lib/cache");
const { sendScholarshipEmail } = await import("@/lib/email");
const { matchAll } = await import("@/lib/match");
const { allow } = await import("@/lib/ratelimit");

const now = new Date("2026-12-20T06:00:00Z");
const text = "Scholarship for girls. Last date 31 December 2026. ".repeat(10);
const answer = JSON.stringify(
  extraction({
    conditions: { gender: { value: "female", quote: "Scholarship for girls" } },
    deadline: { date: "2026-12-31", quote: "Last date 31 December 2026" },
  }),
);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const urls = ["a", "b", "c"].map((p) => `https://tn.gov.in/${p}`);
let calls: string[] = [];
let down: string[] = [];

beforeEach(() => {
  db = fakeDb();
  calls = [];
  down = [];
  sendMail.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string) => {
    const host = new URL(url).hostname;
    calls.push(host);
    if (down.includes(host)) return json({}, 429);
    if (host === "api.tavily.com") {
      return json({ results: [...urls, "https://evil.example/x"].map((u) => ({ url: u, raw_content: text })) });
    }
    return json({ choices: [{ message: { content: answer } }] });
  });
});

async function refreshAll() {
  for (let i = 0; i < 20; i++) {
    const p = await refreshBatch(now);
    if (p.status !== "working") return p;
  }
  throw new Error("did not finish");
}

describe("refresh", () => {
  it("works in batches, caches trusted pages, then does nothing while fresh", async () => {
    expect((await refreshBatch(now)).status).toBe("working");
    expect(await refreshAll()).toMatchObject({ status: "done", incomplete: false });
    const catalogue = await readCatalogue(now);
    expect(catalogue.items.map((i) => i.url).sort()).toEqual(urls);
    expect(catalogue.fresh).toBe(true);
    const before = calls.length;
    await refreshBatch(now);
    expect(calls.length).toBe(before);
    expect(matchAll(student, catalogue.items, now)[0]).toMatchObject({ status: "open", deadline: "2026-12-31" });
  });

  it("falls back to NVIDIA when Groq fails", async () => {
    down = ["api.groq.com"];
    expect((await refreshAll()).status).toBe("done");
    expect(calls).toContain("integrate.api.nvidia.com");
    expect((await readCatalogue(now)).items).toHaveLength(3);
  });

  it("reports failure when both models fail, and can be retried", async () => {
    down = ["api.groq.com", "integrate.api.nvidia.com"];
    expect((await refreshAll()).status).toBe("failed");
    down = [];
    expect((await refreshAll()).status).toBe("done");
  });

  it("is locked while another refresh runs", async () => {
    const [a, b] = await Promise.all([refreshBatch(now), refreshBatch(now)]);
    expect([a.status, b.status].sort()).toEqual(["locked", "working"]);
  });
});

describe("old pages", () => {
  const old = "https://tn.gov.in/old";
  const addOldPage = () =>
    db.collection("scholarship_cache").updateOne(
      { _id: old },
      {
        $set: {
          fetchedAt: new Date("2026-12-17T06:00:00Z"),
          rules: { ...extraction({ name: "Old", conditions: { gender: { value: "female", quote: "q" } } }), verified: ["gender"] },
        },
      },
      { upsert: true },
    );

  it("leaves them out after a successful refresh", async () => {
    await addOldPage();
    expect((await refreshAll()).status).toBe("done");
    const { items } = await readCatalogue(now);
    expect(items.map((i) => i.url).sort()).toEqual(urls);
  });

  it("keeps them, with their date, when the refresh fails", async () => {
    await addOldPage();
    down = ["api.tavily.com"];
    expect((await refreshAll()).status).toBe("failed");
    const { items, fresh } = await readCatalogue(now);
    expect(fresh).toBe(false);
    expect(matchAll(student, items, now)).toMatchObject([{ source: old, readOn: "2026-12-17" }]);
  });

  it("expires a run 24 hours after it started", async () => {
    await refreshAll();
    const at = (hours: number) => new Date(now.getTime() + hours * 3600 * 1000);
    expect((await readCatalogue(at(23))).fresh).toBe(true);
    expect((await readCatalogue(at(24))).fresh).toBe(false);
  });
});

describe("email", () => {
  const result: Result = {
    name: "S", provider: "P", amount: null, deadline: null, status: "unknown",
    reasons: [], checks: [], source: urls[0], applyLink: null, readOn: null,
  };

  it("previews without using the limit unless SEND_EMAILS is exactly true", async () => {
    for (const value of [undefined, "TRUE", "1", "false"]) {
      vi.stubEnv("SEND_EMAILS", value);
      expect((await sendScholarshipEmail(student, [result], now)).status).toBe("preview");
    }
    expect(sendMail).not.toHaveBeenCalled();
    expect(db.data.get("email_log")).toBeUndefined();
  });

  it("sends once per 24 hours, even on a double click", async () => {
    vi.stubEnv("SEND_EMAILS", "true");
    const both = await Promise.all([1, 2].map(() => sendScholarshipEmail(student, [result], now)));
    expect(both.map((o) => o.status).sort()).toEqual(["limited", "sent"]);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const later = new Date(now.getTime() + 25 * 3600 * 1000);
    expect((await sendScholarshipEmail(student, [result], later)).status).toBe("sent");
  });

  it("releases the limit when sending fails, and skips closed-only lists", async () => {
    vi.stubEnv("SEND_EMAILS", "true");
    sendMail.mockRejectedValueOnce(new Error("smtp"));
    await expect(sendScholarshipEmail(student, [result], now)).rejects.toThrow();
    expect((await sendScholarshipEmail(student, [result], now)).status).toBe("sent");
    expect((await sendScholarshipEmail(student, [{ ...result, status: "closed" }], now)).status).toBe("nothing");
  });
});

describe("rate limit", () => {
  it("blocks an IP after the limit", async () => {
    const req = new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4" } });
    for (let i = 0; i < 5; i++) expect(await allow("email", req)).toBe(true);
    expect(await allow("email", req)).toBe(false);
  });
});
