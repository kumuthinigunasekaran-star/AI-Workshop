import { allow } from "./ratelimit";
import { findStudent, parseAdmissionNo, type Student } from "./students";

export const fail = (status: number, error: string) => Response.json({ error }, { status });

/** Rate limit, validate and look up, shared by the match and email routes. */
export async function studentFromRequest(req: Request, kind: "match" | "email"): Promise<Student | Response> {
  if (!(await allow(kind, req))) return fail(429, "Too many requests. Try again in a few minutes.");
  const body = await req.json().catch(() => null);
  const admissionNo = parseAdmissionNo(body?.admission_no);
  if (!admissionNo) return fail(400, "Enter a valid admission number.");
  return (await findStudent(admissionNo)) ?? fail(404, "No student found with that admission number.");
}

export function serverError(e: unknown): Response {
  console.error(e instanceof Error ? `${e.name}: ${e.message}` : "Unknown error");
  return fail(500, "Something went wrong on the server. Please try again.");
}
