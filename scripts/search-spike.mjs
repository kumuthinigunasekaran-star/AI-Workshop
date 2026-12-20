// Shows how much usable text Tavily returns for each trusted domain. Uses 7 searches.
const domains = ["scholarships.gov.in", "tn.gov.in", "aicte-india.org", "reliancefoundation.org",
  "tatatrusts.org", "ffe.org", "vidyasaarathi.co.in"];
for (const domain of domains) {
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.TAVILY_API_KEY}` },
    body: JSON.stringify({ query: "engineering scholarship eligibility", include_domains: [domain],
      include_raw_content: true, max_results: 5 }),
  });
  if (!res.ok) { console.log(domain, "HTTP", res.status); continue; }
  const { results = [] } = await res.json();
  console.log(domain, results.map((r) => (r.raw_content ?? "").length).join(", ") || "no results");
}
