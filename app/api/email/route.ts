import { serverError, studentFromRequest } from "@/lib/api";
import { readCatalogue } from "@/lib/cache";
import { sendScholarshipEmail } from "@/lib/email";
import { matchAll } from "@/lib/match";

export const maxDuration = 60;

/** Accepts only an admission number. The list and the recipient come from the server. */
export async function POST(req: Request) {
  try {
    const student = await studentFromRequest(req, "email");
    if (student instanceof Response) return student;
    const { items } = await readCatalogue();
    return Response.json(await sendScholarshipEmail(student, matchAll(student, items)));
  } catch (e) {
    return serverError(e);
  }
}
