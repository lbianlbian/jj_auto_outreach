# Hunter (funeral homes)

Reference for the Hunter lead source in `gas/src/sources/hunter/`, the way `ingestion.md` is for
Shovels. Agents maintain it: keep it in step with the code and add findings from live runs.
The user's own experiments are in `hunter/` at the repo root (not pushed to Apps Script).

## What runs
`dailyRun()` runs the Hunter step after Shovels ingestion and before sending, behind the same
kill switch (`ingestHunter_` in `daily.js`):

1. `GET /account` (free) for credits left. No credits means no Hunter step that run.
2. For each campaign in `campaigns.js` with `source: 'hunter'` (today only `funeral_homes`):
   1. Find the campaign's static company list by name, or make it (free).
   2. `POST /discover` (free) with the campaign's filters. `discoverBody_` adds the AK and HI
      excludes and leaves out the company list.
   3. Go down the companies in order. Each one that fails a free check (see Filters) is added
      to the list, so Discover stops returning it. Each one that passes gets one `GET /domain-search`
      (paid), is added to the list right away, and its best email becomes a lead.
   4. Stop after `HUNTER_SEARCHES_PER_RUN` (4) searches, or the credits left if fewer. Companies
      after that aren't touched, so a later run picks them up.
3. Leads are appended to the leads tab: `contractor_id` = domain, `zip_code` blank,
   `campaign` = `funeral_homes`. Every search goes to the Drive archive as
   `<day>_hunter_<campaign>_<domain>.json`, with the outcome, the picked email, the Discover
   company and the raw Domain Search response.
4. Sending emails them with the template row whose `campaign` is `funeral_homes`. The leads
   tab is the do-not-contact list, by domain and by email, as for Shovels.

A Hunter failure is written to the `hunter` run_log row's note. It doesn't stop the Shovels
leads from being sent, and it's rethrown at the end so the trigger reports a failed run.

## Credits and the API (checked 2026-11-30)
- Free plan: 50 credits a month, resetting on the account's `reset_date` (2026-12-04 at the
  time). 45 were left on 2026-11-30. The user's plan is to use them up over about 2 weeks of
  testing. 4 searches a weekday was approved for unattended use on 2026-11-30.
- Paid: only Domain Search. It costs 1 credit per call that returns at least one email,
  whatever the number of emails. A repeat of the same search in the same billing period
  is free. The cost is in the `X-Credits-Used` response header. A search with no results is free.
- Free: `/account`, `/discover`, `/companies`, `/company-lists` (and `/company-lists/{id}/companies`).
  Discover is rate-limited to 5/s and 50/min.
- The key goes in the `X-API-KEY` header (works, checked), never in the URL.
- Free plan limits: Discover returns at most 100 companies and `offset` is refused. Domain
  Search returns at most 10 emails (`limit + offset <= 10`). The company list makes paging unnecessary.
- Errors: 401 bad key, 403 rate limit (retried), 429 plan exhausted (not retried), 400 for a
  bad filter value. The body is `{"errors": [{"id", "code", "details"}]}`.

## Discover filters
- `headquarters_location`: include `{country: 'US'}`. Also exclude every other continent: the
  user once got a French company back with only the US include.
- A state exclude must also name the country: `{country: 'US', state: 'HI'}`. A bare
  `{state: 'HI'}` gets HTTP 400 "Country is required when filtering by state".
- **Alaska and Hawaii**: `discoverBody_` adds both excludes to every Hunter campaign's
  request, whatever its config says. Tested in `test/hunter.test.js`. Discover results carry
  no location (just `domain`, `organization`, `emails_count`), so the request is the only
  place this can be enforced.
- `industry`: Hunter has no funeral or death-care industry (full list: `hunter/industry_filter.json`,
  or https://hunter.io/files/industries.json). Tested 2026-11-30 with keywords funeral/mortuary,
  US, headcount 1-200:

  | industry include | matches | first 100 |
  |---|---|---|
  | (none) | 6,840 | noisy: schools, software vendors, a law firm, a credit union |
  | Consumer Services | 1,260 | nearly all funeral homes and cemeteries; all have personal emails |
  | Personal and Laundry Services | 103 | urn shops, pet crematories, a `.com.br`; 39 have no emails |
  | Personal Care Services | 1 | |

  So the campaign uses `Consumer Services`.
- `company_lists.exclude`: the campaign's list. Checked live: a company added to a list
  stops appearing in Discover. `meta.results` still counts it.

## Filters (free, before any search)
In order (`hunterSkipReason` in `leads.js`): domain already in the leads tab; `.edu` or `.gov`;
`emails_count.total` 0; name matches the campaign's `skipNames`; blocklisted company name or
email domain. The `skipNames` for funeral homes catch what Consumer Services still lets
through: "...Funeral Directors Association", "...Foundation", "International Conference of
Funeral Service Examining Boards", "Funeral Consumer Guardian Society", schools. Plain
"association" and "society" are allowed, because "Mt. Elliott Cemetery Association" and
"Cremation Society of Illinois" are real operators.

## Which email
`pickEmail` among the (up to 10) Domain Search emails, skipping Hunter-`invalid` ones and any
already in the leads tab:
1. `type: personal`, `decision_maker: true`, and the position contains director, owner or chief;
2. any other personal address;
3. any address (e.g. `info@`).

Highest `confidence` first within each. A domain with nothing usable is archived as
"no usable email" (it still cost the credit).

## Template
Hunter leads have no permit, state or city, so the `funeral_homes` template row uses only
`{company}` (Hunter's `organization`, which is already in title case). The seed in
`schema.js` is a draft for the user to edit in the Sheet.
