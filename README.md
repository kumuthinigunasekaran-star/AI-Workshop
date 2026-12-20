# ScholarScout

Finds scholarships for engineering students in Tamil Nadu. See [plan.md](plan.md).

**Test data only.** There is no login: anyone with an admission number sees the results.

## Run locally

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill it in.
3. `npm run inspect-db` (read-only: shows the value formats in `students`)
4. `npm run search-spike` (shows which trusted sites return usable text)
5. `npm run dev`, then open http://localhost:3000

`npm test` runs the tests; they need no keys or database.

## Deploy to Vercel

Add the variables from `.env.example` with `SEND_EMAILS=false`, and allow Vercel to reach Atlas.
This usually means allowing `0.0.0.0/0`, so use a strong password and a database user that can
read `students` and write only `scholarship_cache`, `email_log` and `rate_limits`.
The routes ask for up to 60 seconds; confirm your plan allows it.

## Choices made where the plan was silent

- Duplicate pages from the same cycle are merged, keeping the one with the most quoted conditions.
- A page needs at least one quoted condition to be listed.
- One scholarship per page; list pages are discarded.
- A Class 12 rule given as a percentage of marks is "check this yourself", as records hold a percentile.
- Duplicate pages with deadlines over 180 days apart are different cycles; the older one is ignored.
- A deadline or income limit is used only if code can read the same figure from its quote. Otherwise
  the deadline is "unknown" and the income rule is "check this yourself".
- A state category (BC, MBC) against a central "OBC" rule is "check this yourself".
