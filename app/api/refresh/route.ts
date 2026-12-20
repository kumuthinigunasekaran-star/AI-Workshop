import { fail, serverError } from "@/lib/api";
import { refreshBatch } from "@/lib/cache";
import { allow } from "@/lib/ratelimit";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    if (!(await allow("refresh", req))) return fail(429, "Too many requests. Try again in a few minutes.");
    return Response.json(await refreshBatch());
  } catch (e) {
    return serverError(e);
  }
}
