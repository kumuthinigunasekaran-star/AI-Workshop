import nodemailer from "nodemailer";
import { getDb, type Keyed } from "./db";
import type { Result } from "./match";
import type { Student } from "./students";

const DAY_MS = 24 * 3600 * 1000;

export function buildEmail(name: string, results: Result[]) {
  const included = results.filter((r) => r.status !== "closed");
  if (!included.length) return null;
  const blocks = included.map((r, i) =>
    [
      `${i + 1}. ${r.name} (${r.provider})`,
      r.amount && `   Amount: ${r.amount}`,
      r.status === "open"
        ? `   Last date: ${r.deadline}`
        : "   WARNING: the last date is unknown. Confirm on the source page that applications are open.",
      r.reasons.length > 0 && `   Why you match: ${r.reasons.join("; ")}`,
      r.checks.length > 0 && `   Check this yourself: ${r.checks.join("; ")}`,
      r.applyLink && `   Apply: ${r.applyLink}`,
      `   Source: ${r.source}`,
      r.readOn && `   Rules read on: ${r.readOn}`,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  return {
    subject: `${included.length} scholarship(s) you may qualify for`,
    text: `Hello ${name},\n\n${blocks.join("\n\n")}\n\nThese results were read automatically from the pages above and may miss a condition. The source page is the authority.\n\nScholarScout`,
  };
}

export type EmailOutcome =
  | { status: "nothing" | "limited" }
  | { status: "preview" | "sent"; subject: string; text: string };

export async function sendScholarshipEmail(
  student: Student,
  results: Result[],
  now = new Date(),
): Promise<EmailOutcome> {
  const email = buildEmail(student.name, results);
  if (!email) return { status: "nothing" };
  // Only the exact value "true" sends.
  if (process.env.SEND_EMAILS !== "true") return { status: "preview", ...email };

  const log = (await getDb()).collection<Keyed>("email_log");
  const _id = student.admission_no;
  try {
    // Reserve the slot first, so two clicks cannot both send.
    await log.updateOne(
      { _id, expireAt: { $lt: now } },
      { $set: { expireAt: new Date(now.getTime() + DAY_MS) } },
      { upsert: true },
    );
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return { status: "limited" };
    throw e;
  }

  try {
    const transport = nodemailer.createTransport({
      service: "gmail",
      auth: { user: process.env.GMAIL_ADDRESS, pass: process.env.GMAIL_APP_PASSWORD },
      connectionTimeout: 10_000,
      socketTimeout: 20_000,
    });
    await transport.sendMail({ from: process.env.GMAIL_ADDRESS, to: student.email, ...email });
  } catch (e) {
    await log.deleteOne({ _id });
    throw e;
  }
  return { status: "sent", ...email };
}
