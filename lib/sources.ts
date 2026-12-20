/** The only sites results may come from. Subdomains of each are included. */
export const TRUSTED_DOMAINS = [
  "scholarships.gov.in",
  "tn.gov.in",
  "aicte-india.org",
  "reliancefoundation.org",
  "tatatrusts.org",
  "ffe.org",
  "vidyasaarathi.co.in",
];

/** Fixed queries covering every student type. No student details ever go into a query. */
export const SEARCH_QUERIES = [
  "engineering students scholarship Tamil Nadu eligibility last date",
  "BC MBC DNC post matric scholarship Tamil Nadu engineering",
  "SC ST post matric scholarship Tamil Nadu engineering students",
  "minority community scholarship professional courses engineering",
  "girl students scholarship BE BTech AICTE Pragati",
  "first graduate fee concession engineering Tamil Nadu",
  "government school students higher education scholarship Tamil Nadu engineering",
  "differently abled students scholarship engineering AICTE Saksham",
  "orphan or lost parent scholarship engineering AICTE Swanath",
  "low family income scholarship undergraduate engineering",
  "merit scholarship undergraduate engineering students India",
  "hostel students scholarship engineering Tamil Nadu",
];

export function isTrustedUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const host = u.hostname.toLowerCase();
    return TRUSTED_DOMAINS.some((d) => host === d || host.endsWith("." + d));
  } catch {
    return false;
  }
}
