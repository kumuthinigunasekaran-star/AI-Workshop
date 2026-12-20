export type DeadlineStatus = "open" | "closed" | "unknown";

export function todayInIndia(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
}

export function deadlineStatus(date: string | null | undefined, now = new Date()): DeadlineStatus {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "unknown";
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return "unknown";
  return date >= todayInIndia(now) ? "open" : "closed";
}
