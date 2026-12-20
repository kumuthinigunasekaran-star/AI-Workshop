import { getDb } from "./db";

export type Student = {
  admission_no: string;
  name: string;
  email: string;
  course: unknown;
  department: unknown;
  year: unknown;
  cgpa: unknown;
  class12_percentile: unknown;
  family_income: unknown;
  category: unknown;
  state: unknown;
  gender: unknown;
  first_graduate: unknown;
  govt_school: unknown;
  disability: unknown;
  orphan_or_lost_parent: unknown;
  hostel: unknown;
};

/** Accepts only a plain string, so query operators can never reach the database. */
export function parseAdmissionNo(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const s = value.trim();
  return /^[A-Za-z0-9/_-]{2,32}$/.test(s) ? s : null;
}

/** Read-only: this app never writes to `students`. */
export async function findStudent(admissionNo: string): Promise<Student | null> {
  const db = await getDb();
  return db
    .collection<Student>("students")
    .findOne({ admission_no: { $in: [admissionNo, admissionNo.toUpperCase()] } }, { projection: { _id: 0 } });
}
