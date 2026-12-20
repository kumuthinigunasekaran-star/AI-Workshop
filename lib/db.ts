import { MongoClient, type Db, type Document } from "mongodb";

const globalForMongo = globalThis as unknown as { mongo?: Promise<Db> };

/** Collections whose _id is our own string key. */
export type Keyed = Document & { _id: string };

async function connect(): Promise<Db> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");
  const client = await new MongoClient(uri, { serverSelectionTimeoutMS: 8000 }).connect();
  const db = client.db("scholarscout");
  await Promise.all([
    db.collection("scholarship_cache").createIndex({ fetchedAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 }),
    db.collection("email_log").createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection("rate_limits").createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }),
  ]);
  return db;
}

export function getDb(): Promise<Db> {
  globalForMongo.mongo ??= connect().catch((e) => {
    globalForMongo.mongo = undefined;
    throw e;
  });
  return globalForMongo.mongo;
}
