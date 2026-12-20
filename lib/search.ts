import { TRUSTED_DOMAINS, isTrustedUrl } from "./sources";

export type Page = { url: string; text: string };

export async function searchTavily(query: string): Promise<Page[]> {
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.TAVILY_API_KEY}`,
    },
    body: JSON.stringify({
      query,
      include_domains: TRUSTED_DOMAINS,
      include_raw_content: true,
      max_results: 6,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Tavily returned ${res.status}`);
  const data = (await res.json()) as {
    results?: { url: string; content?: string; raw_content?: string | null }[];
  };
  return (data.results ?? [])
    .filter((r) => isTrustedUrl(r.url))
    .map((r) => ({ url: r.url, text: trimPage(r.raw_content || r.content || "") }))
    .filter((p) => p.text.length > 200);
}

const KEYWORDS = /eligib|income|last date|deadline|closing date|cgpa|marks|per ?cent|categor|community|girl|disab|orphan|hostel|amount/i;

/** Keeps pages within the LLM token limit: the opening, then the lines that mention rules. */
export function trimPage(text: string, max = 12_000): string {
  if (text.length <= max) return text;
  const head = text.slice(0, 5000);
  const rest = text
    .slice(5000)
    .split("\n")
    .filter((line) => KEYWORDS.test(line))
    .join("\n");
  return `${head}\n${rest}`.slice(0, max);
}
