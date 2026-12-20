# ScholarScout: build plan

A scholarship agent web app for engineering students in Tamil Nadu. A student types their admission number; the app reads their record from MongoDB, searches trusted scholarship sites, checks the rules and emails them the scholarships they qualify for.

## 1. Agreed decisions

| Topic | Decision |
|---|---|
| Access | No login. The admission number alone shows results. **Test data only.** |
| Rules | Live Tavily search, cached for 24 hours |
| Sources | Government and selected private providers only |
| Eligibility | The LLM extracts rules; **code decides** |
| Unclear conditions | Marked "check this yourself" |
| Deadlines | Open, closed and unknown shown separately |
| Email | Sent from a button, at most once per student per 24 hours, dry run by default |
| Stack | Next.js (App Router, TypeScript) on Vercel serverless |
| LLM | Groq `openai/gpt-oss-120b`, NVIDIA as backup |
| Database | MongoDB Atlas `scholarscout`; `students` is read-only |
| Screen | English, one page, live progress |

**Before any real student data is used:** add a login, such as a one-time code sent to the email on record.

## 2. Existing inputs

- Collection `students` (15 records, already loaded; do not create or seed it). Look up by `admission_no`.
- Fields: `admission_no, name, email, course, department, year, cgpa, class12_percentile, family_income, category, state, gender, first_graduate, govt_school, disability, orphan_or_lost_parent, hostel`.
- `.env.local`: `MONGODB_URI, TAVILY_API_KEY, GROQ_API_KEY, NVIDIA_API_KEY, GMAIL_ADDRESS, GMAIL_APP_PASSWORD, SEND_EMAILS`.

## 3. Flow

1. **Look up** the student.
2. **Refresh the catalogue** if the cache is older than 24 hours: search trusted sites, read pages, extract rules.
3. **Match** every cached scholarship against the record.
4. **Show** results grouped as Open, Deadline unknown, and Closed (apply next cycle), each with reasons and a source link.
5. **Email** on button click.

The "agent" is this fixed sequence. The LLM does not choose the next step.

The catalogue is shared by all students. Search queries come from a fixed list covering all student types (category, gender, first graduate, government school, disability, orphan, income, merit), so no student details go to Tavily or the LLMs.

## 4. Trusted sources

`scholarships.gov.in`, `tn.gov.in` (including subdomains), `aicte-india.org`, `reliancefoundation.org`, `tatatrusts.org`, `ffe.org`, `vidyasaarathi.co.in`

The list lives in one config file. It is passed to Tavily as a domain filter and checked again in code on every result.

## 5. Rules and matching

For each page the LLM returns JSON, validated against a schema:

- name, provider, amount, application link, deadline
- conditions: state, course/department, year, minimum CGPA, minimum Class 12 percentile, maximum family income, category, gender, first graduate, government school, disability, orphan/lost parent, hostel
- any other conditions as plain text
- a supporting quote from the page for each condition and for the deadline

Code checks:

- A quote that is not found in the page text makes that item **unknown**.
- Each condition is **pass**, **fail** or **unknown** (including missing student values).
- Any fail: not shown. No fails: listed as eligible, with unknowns under "check this yourself".
- A page with no extractable conditions is not reported as eligible.
- Deadlines are compared by date in `Asia/Kolkata`; the deadline day itself counts as open.
- A page that is not a scholarship, or not open to engineering students, is discarded.
- Duplicate scholarships are merged by name and provider.

## 6. Email

- Contents: open scholarships, plus unknown-deadline ones with a warning. Closed ones are left out. If there are none, no email is sent.
- The server rebuilds the list itself; it never accepts email content or a recipient from the browser.
- Only `SEND_EMAILS=true` sends. Any other value is a dry run that shows the preview and does not use up the 24-hour limit.
- The limit is reserved in the database before sending, so double clicks cannot send twice. A failed send releases it.
- Check the test records' email addresses before turning sending on.

## 7. Vercel limits and failures

- A full refresh may not fit in one function call, so the browser requests it in **small batches** until done. Each page is cached as soon as it is processed, and progress is shown.
- A lock stops two visitors from refreshing at the same time.
- Page text is trimmed to stay within Groq's token limits.
- LLM errors, rate limits, timeouts or invalid JSON: try NVIDIA. If both fail, skip that page and say the results are incomplete.
- If a refresh fails, show the older cached results with their date.

## 8. Safety

- Keys stay on the server and are never logged. `.env.local` is never committed.
- `admission_no` is validated as a plain string before querying.
- Lookups, refreshes and emails are rate-limited by IP, since there is no login.
- Web page text is treated as data: the LLM has no tools, output must match the schema, and links must be on a trusted domain.
- The screen shows only the name, course and match reasons, not the whole record.

## 9. New collections

| Collection | Purpose | Expiry |
|---|---|---|
| `scholarship_cache` | extracted rules per page, fetch time | stale after 24 h, deleted after 7 days |
| `email_log` | one-per-24-hours limit | 24 h |
| `rate_limits` | request counts and refresh lock | minutes |

## 10. File layout

```
app/page.tsx                  input, progress, results, email button
app/api/match/route.ts        look up student and match cached rules
app/api/refresh/route.ts      process one batch of search/extraction
app/api/email/route.ts        build and send, or preview
lib/db.ts, students.ts        connection and read-only lookup
lib/sources.ts                trusted domains and search queries
lib/search.ts                 Tavily
lib/llm.ts                    Groq with NVIDIA backup
lib/extract.ts, schema.ts     prompt and validation
lib/match.ts, deadline.ts     eligibility and dates
lib/email.ts                  template and Gmail SMTP
lib/cache.ts, ratelimit.ts
tests/
```

## 11. Build steps

Each step ends with its check.

1. **Setup:** give `AI Project` its own git repository (Git currently seems to track from the user folder), add `.gitignore` covering `.env.local`, scaffold Next.js. *Check:* `git status` shows only project files.
2. **Database:** student lookup. Inspect the real value formats (category, year, yes/no fields, income) without changing anything. *Check:* a valid and an invalid admission number behave correctly.
3. **Search spike:** run Tavily on each trusted domain. *Check:* note which return usable text; drop or replace the others, confirming any new domain with the owner.
4. **LLM and extraction:** confirm the NVIDIA endpoint offers a suitable model (preferably `openai/gpt-oss-120b`). *Check:* compare extracted rules by hand for about five pages; force a Groq failure to test the backup.
5. **Matching:** *Check:* unit tests for every condition, unknowns, missing values and deadline boundaries.
6. **Cache, batching and screen:** *Check:* cold and cached runs for several students, including an interrupted refresh.
7. **Email:** *Check:* dry-run preview, the 24-hour limit, then one real send to an inbox you control.
8. **Deploy:** add the environment variables in Vercel, keep `SEND_EMAILS=false`, confirm the current function time limit, and allow Vercel to reach Atlas. *Check:* full run on the live URL.

Note for step 8: Vercel's outgoing IPs are not fixed by default, so Atlas usually has to allow `0.0.0.0/0`. That leaves the database protected only by its credentials: use a strong password and a user that can read `students` and write only the three new collections.

## 12. Done when

- Each of the 15 test students gets grouped results with reasons and source links.
- The same cached rules always give the same result.
- No email is sent unless `SEND_EMAILS=true`.
- A Groq failure still produces results through NVIDIA.
- It works on Vercel without function timeouts.

## 13. Risks

- Some government sites may return little text to Tavily, so coverage may be thin.
- Late December: many 2026–27 deadlines may already have passed, so the Open list may be short.
- The LLM can miss a condition. The source page is the authority, and the screen and email say so.
- OneDrive will try to sync `node_modules`; moving the project outside OneDrive avoids slow builds.
