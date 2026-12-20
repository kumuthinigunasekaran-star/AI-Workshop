"use client";

import { useState, type FormEvent } from "react";
import type { Progress } from "@/lib/cache";
import type { EmailOutcome } from "@/lib/email";
import type { Result } from "@/lib/match";

type Match = {
  name: string;
  course: string;
  results: Result[];
  updatedAt: string | null;
  fresh: boolean;
  incomplete: boolean;
};

const GROUPS = [
  ["open", "Open"],
  ["unknown", "Deadline unknown"],
  ["closed", "Closed (apply next cycle)"],
] as const;

async function post<T>(url: string, body: object = {}): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ?? "The request failed. Please try again.");
  return data as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

export default function Home() {
  const [input, setInput] = useState("");
  const [admissionNo, setAdmissionNo] = useState("");
  const [match, setMatch] = useState<Match | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [email, setEmail] = useState<EmailOutcome | null>(null);
  const [sending, setSending] = useState(false);

  async function refresh() {
    let waits = 0;
    for (let calls = 0; calls < 120; calls++) {
      const p = await post<Progress>("/api/refresh");
      if (p.status === "failed") throw new Error("The search could not be refreshed.");
      if (p.status === "done") return;
      if (p.status === "locked") {
        if (++waits > 30) throw new Error("Another refresh is still running.");
        await sleep(3000);
      }
      setProgress(p);
    }
    throw new Error("The refresh did not finish.");
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const admission_no = input.trim();
    setBusy(true);
    setError("");
    setMatch(null);
    setEmail(null);
    setProgress(null);
    try {
      const first = await post<Match>("/api/match", { admission_no });
      setAdmissionNo(admission_no);
      setMatch(first);
      if (!first.fresh) {
        try {
          await refresh();
        } catch (e) {
          setError(`${message(e)} Showing saved results, which may be old or incomplete.`);
        }
        setMatch(await post<Match>("/api/match", { admission_no }));
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  async function sendEmail() {
    setSending(true);
    setError("");
    try {
      setEmail(await post<EmailOutcome>("/api/email", { admission_no: admissionNo }));
    } catch (e) {
      setError(message(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <main>
      <h1>ScholarScout</h1>
      <p>Scholarships for engineering students in Tamil Nadu.</p>
      <p className="note">Demo with test data only.</p>
      <form onSubmit={onSubmit}>
        <input
          aria-label="Admission number"
          placeholder="Admission number"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          required
        />
        <button disabled={busy}>{busy ? "Working…" : "Find scholarships"}</button>
      </form>

      <div aria-live="polite">
        {busy && progress && progress.total > 0 && (
          <p>
            {progress.stage}: {progress.done} of {progress.total}
            <progress value={progress.done} max={progress.total} />
          </p>
        )}
        {error && <p className="error">{error}</p>}
      </div>

      {match && (
        <section>
          <h2>{match.name}</h2>
          <p>{match.course}</p>
          <p className="note">
            {match.updatedAt
              ? `Rules last read ${new Date(match.updatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}.`
              : "No rules have been read yet."}
            {match.incomplete && " Some pages could not be read, so results are incomplete."}
          </p>
          {!busy && match.results.length === 0 && <p>No matching scholarships were found.</p>}

          {GROUPS.map(([status, title]) => {
            const list = match.results.filter((r) => r.status === status);
            if (!list.length) return null;
            return (
              <section key={status}>
                <h2>
                  {title} ({list.length})
                </h2>
                {list.map((r) => (
                  <article key={r.source}>
                    <h3>{r.name}</h3>
                    <div className="note">{r.provider}</div>
                    {r.amount && <div>Amount: {r.amount}</div>}
                    {r.deadline && <div>Last date: {r.deadline}</div>}
                    {r.reasons.length > 0 && (
                      <>
                        <strong>Why you match</strong>
                        <ul>{r.reasons.map((x, i) => <li key={i}>{x}</li>)}</ul>
                      </>
                    )}
                    {r.checks.length > 0 && (
                      <>
                        <strong>Check this yourself</strong>
                        <ul>{r.checks.map((x, i) => <li key={i}>{x}</li>)}</ul>
                      </>
                    )}
                    {r.applyLink && (
                      <div>
                        <a href={r.applyLink} target="_blank" rel="noreferrer">Apply</a>
                      </div>
                    )}
                    <a href={r.source} target="_blank" rel="noreferrer">Source page</a>
                    {r.readOn && <div className="note">Rules read on {r.readOn}</div>}
                  </article>
                ))}
              </section>
            );
          })}

          <p className="note">
            Rules are read automatically and a condition can be missed. The source page is the authority.
          </p>

          {!busy && match.results.some((r) => r.status !== "closed") && (
            <button onClick={sendEmail} disabled={sending || email?.status === "sent"}>
              {sending ? "Sending…" : "Email me these"}
            </button>
          )}
          {email?.status === "sent" && <p>Email sent to the address on your record.</p>}
          {email?.status === "limited" && <p>An email was already sent in the last 24 hours.</p>}
          {email?.status === "nothing" && <p>There is nothing open to email.</p>}
          {email?.status === "preview" && (
            <>
              <p>Sending is turned off. This is a preview of the email:</p>
              <pre>{`Subject: ${email.subject}\n\n${email.text}`}</pre>
            </>
          )}
        </section>
      )}
    </main>
  );
}
