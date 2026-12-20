/* eslint-disable @typescript-eslint/no-explicit-any */
/** Just enough of the MongoDB collection API for these tests. */
export function fakeDb() {
  const data = new Map<string, Map<string, any>>();
  const col = (name: string) => {
    if (!data.has(name)) data.set(name, new Map());
    return data.get(name)!;
  };
  const matches = (doc: any, filter: any) =>
    Object.entries(filter).every(([k, v]: [string, any]) =>
      v?.$lt !== undefined ? doc[k] < v.$lt : v?.$in ? v.$in.includes(doc[k]) : doc[k] === v,
    );
  const update = (name: string, filter: any, change: any, upsert?: boolean) => {
    const rows = col(name);
    let doc = [...rows.values()].find((d) => matches(d, filter));
    if (!doc) {
      if (!upsert) return null;
      if (rows.has(filter._id)) throw Object.assign(new Error("duplicate key"), { code: 11000 });
      doc = { _id: filter._id, ...structuredClone(change.$setOnInsert ?? {}) };
      rows.set(doc._id, doc);
    }
    Object.assign(doc, structuredClone(change.$set ?? {}));
    for (const [k, n] of Object.entries(change.$inc ?? {})) doc[k] = (doc[k] ?? 0) + (n as number);
    return structuredClone(doc);
  };
  return {
    data,
    collection: (name: string) => ({
      find: () => ({ toArray: async () => structuredClone([...col(name).values()]) }),
      findOne: async (f: any) => structuredClone([...col(name).values()].find((d) => matches(d, f)) ?? null),
      updateOne: async (f: any, c: any, o?: any) => void update(name, f, c, o?.upsert),
      findOneAndUpdate: async (f: any, c: any, o?: any) => update(name, f, c, o?.upsert),
      deleteOne: async (f: any) => void col(name).delete(f._id),
    }),
  };
}
