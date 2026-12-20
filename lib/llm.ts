import type { z } from "zod";

const providers = () => [
  {
    name: "Groq",
    url: "https://api.groq.com/openai/v1/chat/completions",
    key: process.env.GROQ_API_KEY,
    model: "openai/gpt-oss-120b",
    timeout: 15_000,
  },
  {
    name: "NVIDIA",
    url: "https://integrate.api.nvidia.com/v1/chat/completions",
    key: process.env.NVIDIA_API_KEY,
    model: process.env.NVIDIA_MODEL || "openai/gpt-oss-120b",
    timeout: 30_000,
  },
];

/** Tries Groq, then NVIDIA. Any HTTP error, timeout, bad JSON or schema mismatch moves on. */
export async function askJson<S extends z.ZodTypeAny>(
  system: string,
  user: string,
  schema: S,
): Promise<z.infer<S>> {
  const errors: string[] = [];
  for (const p of providers()) {
    try {
      const res = await fetch(p.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.key}` },
        body: JSON.stringify({
          model: p.model,
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
        signal: AbortSignal.timeout(p.timeout),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return schema.parse(JSON.parse(data.choices[0].message.content));
    } catch (e) {
      errors.push(`${p.name}: ${e instanceof Error ? e.name + " " + e.message.slice(0, 200) : "failed"}`);
    }
  }
  throw new Error(errors.join("; "));
}
