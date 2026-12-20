import { getDb, type Keyed } from "./db";
import { extractRules, verify, type Rules } from "./extract";
import type { CachedRules } from "./match";
import { searchTavily, type Page } from "./search";
import { SEARCH_QUERIES, isTrustedUrl } from "./sources";

export const DAY_MS = 24 * 3600 * 1000;
const RUN_ID = "__run__";
const LOCK_ID = "refresh-lock";
const QUERIES_PER_BATCH = 4;
const PAGES_PER_BATCH = 2;

type Run = {
  _id: string;
  startedAt: Date;
  fetchedAt: Date; // used by the 7 day expiry index
  nextQuery: number;
  searchFailures: number;
  queue: Page[];
  seen: string[];
  total: number;
  extracted: number;
  failed: number;
  completedAt: Date | null;
};

export type Progress = {
  status: "working" | "done" | "locked" | "failed";
  stage: string;
  done: number;
  total: number;
  incomplete: boolean;
};

export type Catalogue = { items: CachedRules[]; updatedAt: Date | null; fresh: boolean; incomplete: boolean };

const cache = async () => (await getDb()).collection<Keyed>("scholarship_cache");

export async function readCatalogue(now = new Date()): Promise<Catalogue> {
  const docs = await (await cache()).find().toArray();
  const run = docs.find((d) => d._id === RUN_ID) as unknown as Run | undefined;
  // Fresh counts from the start of a successful run, so every page it read is still under 24 hours old.
  const fresh = !!run?.completedAt && now.getTime() - run.startedAt.getTime() < DAY_MS;
  // After a successful refresh, older pages are ones the search no longer returned or could not be
  // re-read. Without one, they are all we have, and each result carries the date it was read.
  const pages = docs.filter(
    (d) => d._id !== RUN_ID && (!fresh || now.getTime() - (d.fetchedAt as Date).getTime() < DAY_MS),
  );
  const times = pages.map((d) => (d.fetchedAt as Date).getTime());
  return {
    items: pages.map((d) => ({ url: d._id, rules: d.rules as Rules, fetchedAt: d.fetchedAt as Date })),
    updatedAt: times.length ? new Date(Math.max(...times)) : null,
    fresh,
    incomplete: !!run && (run.failed > 0 || run.searchFailures > 0),
  };
}

async function lock(now: Date): Promise<boolean> {
  const locks = (await getDb()).collection<Keyed>("rate_limits");
  const expireAt = new Date(now.getTime() + 70_000);
  try {
    // Matches an expired lock, or inserts one. A live lock makes the insert collide.
    await locks.updateOne({ _id: LOCK_ID, expireAt: { $lt: now } }, { $set: { expireAt } }, { upsert: true });
    return true;
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return false;
    throw e;
  }
}

const unlock = async () => {
  await (await getDb()).collection<Keyed>("rate_limits").deleteOne({ _id: LOCK_ID });
};

const progress = (run: Run, status: Progress["status"]): Progress => {
  const searching = run.nextQuery < SEARCH_QUERIES.length;
  return {
    status,
    stage: searching ? "Searching trusted sites" : "Reading scholarship pages",
    done: searching ? run.nextQuery : run.total - run.queue.length,
    total: searching ? SEARCH_QUERIES.length : run.total,
    incomplete: run.failed > 0 || run.searchFailures > 0,
  };
};

const idle = (status: Progress["status"], stage: string): Progress => ({
  status,
  stage,
  done: 0,
  total: 0,
  incomplete: false,
});

async function search(run: Run) {
  const queries = SEARCH_QUERIES.slice(run.nextQuery, run.nextQuery + QUERIES_PER_BATCH);
  const settled = await Promise.allSettled(queries.map(searchTavily));
  run.nextQuery += queries.length;

  for (const result of settled) {
    if (result.status === "rejected") {
      run.searchFailures++;
      console.error("Search failed:", String(result.reason));
      continue;
    }
    for (const page of result.value) {
      if (!isTrustedUrl(page.url) || run.seen.includes(page.url)) continue;
      run.seen.push(page.url);
      run.queue.push(page);
    }
  }
  run.total = run.queue.length;
}

async function extract(run: Run, now: Date) {
  const col = await cache();
  const batch = run.queue.slice(0, PAGES_PER_BATCH);
  await Promise.all(
    batch.map(async (page) => {
      try {
        const rules = verify(await extractRules(page), page.text);
        await col.updateOne({ _id: page.url }, { $set: { fetchedAt: now, rules } }, { upsert: true });
        run.extracted++;
      } catch (e) {
        run.failed++;
        console.error("Extraction failed:", page.url, String(e));
      }
    }),
  );
  run.queue = run.queue.slice(batch.length);
}

/** Does one small piece of the refresh. The browser calls this until the status is "done". */
export async function refreshBatch(now = new Date()): Promise<Progress> {
  if ((await readCatalogue(now)).fresh) return idle("done", "Up to date");
  if (!(await lock(now))) return idle("locked", "Another refresh is running");
  try {
    const col = await cache();
    let run = (await col.findOne({ _id: RUN_ID })) as unknown as Run | null;
    if (!run || run.completedAt || now.getTime() - run.startedAt.getTime() >= DAY_MS) {
      run = {
        _id: RUN_ID, startedAt: now, fetchedAt: now, nextQuery: 0, searchFailures: 0,
        queue: [], seen: [], total: 0, extracted: 0, failed: 0, completedAt: null,
      };
    }

    if (run.nextQuery < SEARCH_QUERIES.length) await search(run);
    else await extract(run, now);

    const finished = run.nextQuery >= SEARCH_QUERIES.length && run.queue.length === 0;
    // If nothing worked at all, drop the run so the next visit starts again.
    const broken =
      finished &&
      (run.searchFailures === SEARCH_QUERIES.length || (run.failed > 0 && run.extracted === 0));
    if (finished && !broken) run.completedAt = now;
    run.fetchedAt = now;

    if (broken) await col.deleteOne({ _id: RUN_ID });
    else await col.updateOne({ _id: RUN_ID }, { $set: run }, { upsert: true });

    return progress(run, broken ? "failed" : finished ? "done" : "working");
  } finally {
    await unlock();
  }
}
