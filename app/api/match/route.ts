import { serverError, studentFromRequest } from "@/lib/api";
import { readCatalogue } from "@/lib/cache";
import { matchAll } from "@/lib/match";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const student = await studentFromRequest(req, "match");
    if (student instanceof Response) return student;
    const catalogue = await readCatalogue();
    // Only the name, course and match reasons leave the server, never the record.
    return Response.json({
      name: student.name,
      course: [student.course, student.department].filter(Boolean).join(" "),
      results: matchAll(student, catalogue.items),
      updatedAt: catalogue.updatedAt,
      fresh: catalogue.fresh,
      incomplete: catalogue.incomplete,
    });
  } catch (e) {
    return serverError(e);
  }
}
