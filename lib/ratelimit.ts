import { getDb, type Keyed } from "./db";

const WINDOW_MS = 10 * 60 * 1000;
const LIMITS = { match: 30, refresh: 150, email: 5 };

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
}

export async function allow(kind: keyof typeof LIMITS, req: Request, now = Date.now()): Promise<boolean> {
  const db = await getDb();
  const window = Math.floor(now / WINDOW_MS);
  const doc = await db.collection<Keyed>("rate_limits").findOneAndUpdate(
    { _id: `${kind}:${clientIp(req)}:${window}` },
    { $inc: { count: 1 }, $setOnInsert: { expireAt: new Date((window + 1) * WINDOW_MS) } },
    { upsert: true, returnDocument: "after" },
  );
  return (doc?.count ?? 1) <= LIMITS[kind];
}
