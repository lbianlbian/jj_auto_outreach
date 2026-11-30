# CLAUDE.md

A CS 146S (Stanford) project that automates B2B cold outreach for JoJoSpring
(jojospring.com), a small online lighting-fixture store. The pipeline finds electrical
contractors who recently filed permits, emails them a pitch, and tracks responses. The
goal is a steady trickle of about 10 new leads a day until someone who needs light
fixtures replies. It doesn't try to cover every contractor.

## Ownership of docs
- `README.md` is the human-readable version, maintained by the user. **Don't edit it**
  unless asked. If it disagrees with this file, `README.md` wins. Tell the user about the
  drift instead of guessing.
- `docs/proposal.md` and `docs/technical_spec.md` were written before any work started.
  Use them for business context and for what each stage should do. Two parts are superseded:
  their "LLM writes each email" step, and their infrastructure (Render.com cron,
  Postgres, a separate dashboard). See Decisions. Where research changes something else,
  the user will say so.
- `docs/ingestion.md` is the detailed reference for the Shovels API, credits, data lag
  and lead filters. Read it before touching ingestion. Agents maintain it: keep it in step
  with `gas/src/` and add new findings from live runs.
- `docs/hunter.md` is the same for the Hunter source (funeral homes): API, credits, Discover
  filters, email choice. Agents maintain it the same way. `hunter/` at the repo root is the
  user's scratch (examples, saved responses). Keep API keys out of it: `test.py` has a placeholder.
- `docs/sheets.md` describes the Sheet's tabs and columns. It's the user's; don't edit it,
  but suggest changes. `gas/src/sheet/schema.js` mirrors it.
- `docs/plan.md` is the human-written task plan that gets turned into Linear tasks. Don't
  edit it unless asked. Suggesting tasks to add, change or remove is welcome.

## Status

| Stage | State | Where |
|---|---|---|
| Ingestion | Done (Apps Script). Runs inside `dailyRun()` behind the credit guard. Targeting filters (JJ-34): two searches (electricians and GCs, 10 leads in any mix, GCs first on even days), residential, tag/trade/industry-code excludes. Pushed and run live 2026-11-18: the first run spent 20 credits in PA and found 0 leads (cause not known yet; watching later runs) |  `gas/src/sources/shovels/`, writes the leads tab. See `docs/ingestion.md` |
| Hunter (funeral homes) | JJ-41. Built and tested offline 2026-11-30; not yet pushed or run live. Needs `HUNTER_API_KEY` in Script Properties, and the funeral row added to the live template tab by hand | `gas/src/sources/hunter/`, `gas/src/campaigns.js`. Runs in `dailyRun()` after Shovels: free Discover, then up to `HUNTER_SEARCHES_PER_RUN` (4) paid Domain Searches. Leads go in the leads tab with `campaign` = `funeral_homes`, `contractor_id` = domain. See `docs/hunter.md` |
| Send email | Done (JJ-12). Real contractors emailed. Each lead gets its campaign's template row | `gas/src/outreach/send.js`. Fills the hand-edited `template` tab and sends via `GmailApp`; runs only when the kill switch says "yes" |
| Bounces | Done (JJ-23). Verified live: `checkBounces()` marked the first real bounce | `gas/src/outreach/bounces.js`. Skips domains with no MX record before sending; `checkBounces()` matches Gmail bounce notices to leads. Both write `email_success` |
| Tracking | Sent emails: done (JJ-12 writes `emailed_at`, `thread_id`). Kill switch: done (JJ-13). Reply tracking: Backlog (JJ-14), since no one has replied yet; the user watches the inbox by hand | Apps Script + Google Sheet |
| Dashboard | Done (JJ-15). Verified live: the shared `/exec?key=` link works |  `gas/src/dashboard/dashboard.js`. `doGet()` serves a read-only summary of the Sheet as the Apps Script web app, public behind a `?key=` link |
| Scheduling | Done (JJ-20). Triggers installed; verified live: a run completed and logged | `gas/src/daily.js`. `dailyRun()` = kill switch → bounce check → credit guard → Shovels ingestion → Hunter step → send → one `run_log` row per source. `setupTriggers()` schedules it weekdays 7–8am PT |
| Drive archive | Pushed; `setup()` made the folder 2026-11-19 (JJ-38). Waiting for the first run to fill it. Agents read it through the Drive connector (see Reading the logs) | `gas/src/sources/shovels/archive.js`. `dailyRun()` saves one JSON file per contractor bought (leads and skips, with the outcome) to the Drive folder `setup()` makes. See `docs/ingestion.md` |
| Dry run | Built, tested offline; not yet pushed or run in GAS | `gas/src/dryrun/`. `dryRun()` in GAS, `npm run dry-run` locally. Fakes sit at the `services` boundary (see Hard rules) |

**Next step:** JJ-34 is done and live. Its first run found 0 leads in PA, so check the
`skipped: {...}` counts if later runs also come back empty. The targeting rules are in `README.md` "Targeting", the evidence in
`docs/responders.md`. JJ-25 (permit street address) was canceled; see Decisions. JJ-26 (job timing) was merged into
follow-ups (JJ-16). Reply tracking (JJ-14) and follow-ups (JJ-16) wait until someone replies. The kill switch (JJ-13) gates every entry point: `dailyRun()` makes no
Shovels calls unless it says "yes", and sending checks it too. Linear has the current task
list and order. See Linear below.

## Linear (task tracking)
Tasks live in the Linear project **JJ auto outreach** (team `JJ`), reached through the
`linear-server` MCP. Using it is a course requirement, so Linear must not drift from the
repo.

- **Use it to get your bearings.** At the start of a task, or whenever you're unsure what's
  done, what's next or why something is scoped the way it is, list the project's issues.
  Each issue description has the scope, constraints and "done when" for that piece of work,
  and blocked-by relations show the order. If Linear and the code disagree, trust the code
  and tell the user.
- **End every task by suggesting Linear updates.** As the last step, list the changes
  your work implies: status moves (Todo → In Progress → Done), new issues you discovered,
  issues to edit (scope, description, dependencies), and issues to cancel or remove. Give
  the issue IDs. Apply them once the user agrees. Never delete an issue without asking;
  prefer Canceled.
- **New issues** get a title, a description (scope, constraints, "done when"), a status,
  a priority (High/Medium/Low), the `JJ auto outreach` project and blocked-by relations
  where they apply. Match the style of the existing issues.
- **Remind the user to update `docs/plan.md`** whenever a Linear change adds, finishes,
  renames or removes a task. That file is theirs to edit, so don't change it yourself.
  Say which lines need to change.

## Decisions (don't re-litigate)
- **The Sheet is declared in code.** `gas/src/sheet/schema.js` lists every tab and column and
  mirrors `docs/sheets.md`. `setup()` creates the spreadsheet on its first run, keeps its
  ID in Script Properties (`SPREADSHEET_ID`), and on every run adds any missing tabs or
  columns. It never deletes, renames, reorders or overwrites anything. The store finds
  columns by header name. When `docs/sheets.md` changes, update `schema.js` to match.
  If they disagree, tell the user.
- **No seen-contractors list in GAS.** Shovels bills a repeat contractor whether or not
  we skip it, so the list saved no credits. The leads tab is the do-not-contact-again
  list, by `contractor_id` and email. Rejected contractors aren't stored and just get
  filtered again, which is free.
- **Keep the Sheet minimal.** Leads are `contractor_id, emailed_at, name, thread_id, zip_code, email_success, email, campaign`
  only (`zip_code` is for matching orders from people who never replied). Anything else (city, phone, tags) can be fetched again from Shovels by id. Add a column
  only when a stage needs it. Leads are written with a blank `emailed_at` as soon as they're
  paid for, then each row gets `emailed_at` and `thread_id` right after its email goes out.
- **`targetLeads` is a minimum, not a cap.** Every lead on a page that was paid for is
  written, even past the target. Pages still shrink to what's needed, so it rarely matters.
- **Everything runs in Google Apps Script (GAS), developed locally with `clasp`.** This
  replaces the Render.com + Postgres plan. Reasons (from `README.md`): clasp lets agents
  develop and deploy GAS, Render cron jobs cost money, a Sheet-based system is simpler
  for a non-technical business owner to use, and practicing agentic GAS development is
  a course goal. Don't propose Render, Postgres, a Cloud-project Gmail API client, or a
  self-hosted MCP server for Apps Script.
- **Google Sheets is the datastore and the dashboard.** Leads, sent emails, replies,
  the search log, the blocklist and the kill switch live in Sheet tabs.
  The Sheet also powers a simple HTML dashboard served by the Apps Script web app. Both
  views stay available: the Sheet for raw data and editing, the HTML page for a summary.
- **The Python ingestion was ported to JS tests-first, then deleted** (2026-10-26, after
  a live run). It's in git history; `docs/ingestion.md` holds what it taught us. Don't
  bring it back.
- **Emails come from a template, not an LLM.** The Shovels data has no bio or free text
  worth personalizing from. Website, LinkedIn, revenue, employee count and industry codes are
  usually null (filled for some contractors; see `docs/responders.md`). The template takes slots (contact name, company, city, and project type
  from `tag_tally`). The user writes and edits the template by hand. Don't build LLM
  generation of templates or emails.
- **Emails don't name the permit's street address** (JJ-25 canceled 2026-11-18). Contractor
  search returns no permit addresses. Getting one takes `/contractors/{id}/permits` at about 1
  extra credit per lead. That endpoint has no date or tag filter, so the newest permit may not be
  the job that matched the search, or one that needs fixtures. `{a_project_type}` and `{state}`
  already tie the email to a real recent permit for free.
- **No permit-status filter.** Excluding `inactive` permits would rarely remove anyone, because
  we search days that are only about 9 days old. An allow-list would also drop `unknown`-status
  permits. Not worth the complexity.
- **A planned later LLM use is lead filtering.** It would be a yes/no "does this company
  buy light fixtures?" check, e.g. to drop fire-alarm and sprinkler companies, which
  pass the electrical classification filter today. Not implemented.
- **Never ship to Alaska or Hawaii.** This is enforced in three places in `gas/src/`,
  each with a test (see `docs/ingestion.md`). Keep all three, and no new stage may undo it.
  The Hunter source adds a fourth: `discoverBody_` excludes AK and HI from every Hunter
  campaign's Discover request (`docs/hunter.md`).
- **Campaigns, not one global target** (2026-11-30, funeral homes via Hunter). `campaigns.js`
  maps each campaign to its lead source. Lead rows and template rows carry `campaign` (blank =
  `contractors`), and that picks the template row. run_log rows carry `source` instead, because
  credits belong to a source. Hunter leads share the leads tab: `contractor_id` = the company's
  domain, `zip_code` blank. Hunter's own company list, not the search_log tab, records which
  domains a campaign has looked at. The Sheet's blocklist still applies to every campaign.
  One kill switch covers both sources. Hunter emails have no cap of their own (they count
  toward `MAX_EMAILS_PER_RUN`).

## Commands
```
# Shovels CLI (repo root; needs SHOVELS_API_KEY from .env in the environment)
shovels_executable/shovels.exe <cmd> --schema      # response fields, free
shovels_executable/shovels.exe <cmd> --dry-run     # exact HTTP request, free

# Apps Script (run from gas/)
npm test                                           # Node tests for src/; offline, no credits
npm run dry-run [-- <entry>]                       # the real pipeline on a fake Sheet + fake Shovels/Hunter/DNS/Gmail; prints
                                                   # every call, email and Sheet row it would write. Free, offline
clasp push --force                                 # local files -> GAS project (--force skips the manifest prompt)
clasp update-deployment AKfycbzttfPqnnnXb2tb15BGEfOeQr5R-T-1cA0y2Hi4Shh3xWs1zCyYabB_i7jF5Lmn6-Pg -d "<what changed>"
                                                   # point the dashboard web app at the pushed code, same /exec URL
clasp open                                         # open the script in the editor
```
Windows machine, Node 22. Functions run from the Apps Script editor (the user clicks
Run): `clasp run` and `clasp logs` need a user-managed GCP project that isn't set up
(JJ-21). `clasp create` overwrites `src/appsscript.json`; restore it if that happens.
clasp v3 renamed some commands (e.g. `update-deployment`), so check `clasp --help`
before relying on the names above.

## Reading the logs
Agents read what runs did through the **claude.ai Google Drive** MCP connector, signed in
to the Google account that owns the script, the Sheet and the folder (`README.md`
"Logging"). Use it to read only: never edit, move, share or trash these files through it.
- **`run_log` tab** of the spreadsheet "JoJoSpring outreach"
  (ID `1VZ9zjY5LbWQmXqMeohiMdlRjxXOw1--iH7XbVTqt6Go`): one row per source (`shovels`, `hunter`)
  per `dailyRun()`, with that source's credits, leads, emails sent and a note (errors, the kill
  switch, Drive archive failures).
  `read_file_content` on that ID returns every tab at once, so it's large: read it once per task.
- **"JoJoSpring Shovels records" folder** (ID `1TXBrcLwbEuC-lEvbjAxlUHy5lTHbP9qD`): one JSON
  file per contractor bought, named `<day bought>_<state>_<search>_<permit day>_<contractor id>.json`, with
  the outcome (lead or skip reason) and the raw Shovels record (format in `docs/ingestion.md`).
  Find files with `search_files`, e.g. `parentId = '<folder ID>' and title contains '2026-11-20_PA'`,
  then read one. Use these to audit a run instead of buying records again. Hunter searches
  go in the same folder as `<day>_hunter_<campaign>_<domain>.json` (format in `docs/hunter.md`).
- **Not reachable:** the editor's execution logs (`console.log`, e.g. the `skipped: {...}`
  counts). Those need `clasp logs` (JJ-21), or the user copies them from the editor.

## Hard rules
- **Shovels credits are scarce and real.** Billing is 1 credit per record returned. The
  account has a 500-credit rolling 30-day limit, and most of it is used up. **Never make
  a paid Shovels call unless the user approves it first.** That covers running a GAS
  function that fetches from Shovels (`dailyRun()`),
  and creating or enabling a trigger that does. Sending email is also live: `sendPendingEmails()` and
  `dailyRun()` email real contractors when the kill switch says "yes", so run them only with approval. Free calls: `--schema`, `--dry-run`,
  `GET /usage`, `/meta/coverage`, and any response with zero records.
- **Unattended credit spending is approved only behind the guard** (user sign-off
  2026-10-28). `dailyRun()` checks the free `GET /usage` and skips ingestion below
  `MIN_CREDITS_TO_RUN` (20), fetches at most `RUN_CREDIT_CAP` (20) contractors a run,
  honors the kill switch, and logs every run to the `run_log` tab. Both numbers are in
  `gas/src/daily.js` and are the user's; don't change them, or the cap above the floor,
  without asking. The guard's tests are in `gas/test/daily.test.js`. Any other trigger
  that spends credits needs its own sign-off.
- **Hunter credits are real too.** Only Domain Search costs anything: 1 credit per search
  that returns emails (free plan: 50 a month). Unattended spending is approved for
  `HUNTER_SEARCHES_PER_RUN` (4) searches a `dailyRun()` (user sign-off 2026-11-30), fewer if
  fewer credits are left. That number is the user's. Any other paid Hunter call needs approval
  first. Discover, account, companies and company lists are free. The key is `HUNTER_API_KEY`
  in Script Properties, sent as the `X-API-KEY` header, never in a URL. Never print or commit it.
- **The API silently ignores unknown parameters**, and those calls still cost credits.
  Check parameter names with `--dry-run` before any approved paid call that sends new
  or changed parameters.
- `.env` holds `SHOVELS_API_KEY` locally. In GAS the key lives in Script Properties,
  never in source files that clasp pushes. Never print it, log it or commit it.
- **OAuth consent is manual.** Scopes are declared in `appsscript.json` (`oauthScopes`).
  The first deploy, and any scope change (e.g. adding Sheets), requires the user to run a
  function in the editor and click through consent. Tell the user when that's needed.
  Don't try to work around it. Create triggers in code (a `setupTriggers()` function),
  and have the user run it in the same editor step.
- **Deploy to the existing deployment** (`-i <deploymentId>`) so the `/exec` URL doesn't
  change. Never create a new deployment unless asked. A web app deployed as "Anyone"
  must check a shared secret from Script Properties in the request. The dashboard is
  deployed as "Anyone, even anonymous" and `doGet()` checks `?key=` against `DASHBOARD_KEY`
  (`setup()` makes the key once and logs the share link; `resetDashboardKey()` revokes old links). Any
  future POST handler (e.g. a kill-switch button) must check a secret in the request body.
- The leads and search_log tabs are written by the script; the blocklist and kill_switch
  tabs are edited by hand. Add bad domains and companies to the blocklist tab (the seed
  list in `schema.js` only applies when the tab is first created).
- All Sheet access goes through `gas/src/sheet/store.js` (`sheet/setup.js` builds the Sheet), so the
  rest of the code doesn't know where data lives.
- **Tests must stay offline.** Pass a fetch function and the Google services into the
  logic instead of calling `UrlFetchApp`, `GmailApp` or `SpreadsheetApp` directly, so
  tests can pass fakes. Only `main.js` touches the real services. When you change how
  leads are paged through, make sure the paging test (`no paid contractor goes unused`)
  still passes, because it catches credit waste.
- **Every outside effect goes through `services`** (`liveServices_()` in `main.js`:
  spreadsheet, fetch (GET, or POST with a JSON body), sleep, clock, sendMail, searchMail, saveJson). That boundary is what the dry
  run fakes, so it stays accurate however the stages change. A new kind of effect gets a
  key in `liveServices_()` and a fake in `runDry_` (`dryrun/dry_run.js`); a new HTTP host
  or Shovels endpoint gets a fake route in `dryrun/fake_world.js`; a new entry point gets
  a line in `DRY_RUN_ENTRIES`. `test/dryrun.test.js` fails if a file other than `main.js`
  names a Google service, or if any entry point fails its dry run. `dryRun()` in GAS is
  free and safe (real Sheet copied into memory, nothing sent or billed), so it needs no approval.

## Layout
```
docs/                 proposal.md, technical_spec.md, plan.md, sheets.md, ingestion.md, hunter.md (see Ownership of docs),
                      responders.md (Shovels data on who responded to outreach, and what it says about targeting)
hunter/               the user's Hunter scratch (test.py, saved responses, industry list); no keys in it
shovels_executable/   vendored Shovels CLI binary (gitignored) and its README
gas/                  Apps Script project: clasp root, package.json (npm test)
  src/                pushed by clasp
    main.js           entry points; the only file that touches real Google services
    daily.js          dailyRun() orchestration, credit guards (Shovels and Hunter), trigger schedule
    campaigns.js      CAMPAIGNS: each campaign's lead source and its source settings (Hunter's Discover filters)
    appsscript.json
    sheet/            schema, setup, store: all Sheet access
    sources/shovels/  client, filters, leads, archive: the Shovels lead source (ingestion) and its Drive archive
    sources/hunter/   client, leads, archive: the Hunter lead source (funeral homes)
    outreach/         send, bounces (later: replies, follow-ups)
    dashboard/        dashboard: the doGet() web app
    dryrun/           dry_run (runDry_, DRY_RUN_ENTRIES), fake_world (fake Shovels/Hunter/DNS/mailbox/Sheet), memory_sheet
  tools/dry-run.js    npm run dry-run (never pushed)
  test/               Node tests (never pushed), flat. gas.js loads src/**/*.js into one shared scope like GAS; fakes.js
```
All `src/` files, in every subfolder, share one global scope, as in Apps Script, so
nothing is imported or exported and a file's folder doesn't change how it's loaded (clasp
pushes subfolders as `folder/file`). Keep top-level code to declarations that don't read
other files' values, because load order across files isn't guaranteed. Tests compare
vm-made values through the `assert` in `test/gas.js`. Orchestration (`main.js`,
`daily.js`) stays at the top of `src/`; a new lead source gets its own folder under
`sources/`.

## Known gaps relevant to the next stages
- Rows written before sending existed have no state in the Sheet, so their emails use the
  slot fallback ("your area"). `TEMPLATE_SLOTS` in `send.js` holds the slots and fallbacks.
- `primary_email` is sometimes a role address (`accounting@`, `licensing@`) or a
  permit-service address. Role addresses are accepted. Permit-service domains belong in
  the blocklist.
- Reply tracking (JJ-14) can use the `thread_id` that sending saves on each lead row. The
  template asks people to reply "no thanks" to opt out, so any reply must stop further
  emails to that lead, including follow-ups (JJ-16).
  Bounce notices are not replies: reply tracking must skip what `findBounces()` treats as a
  bounce, and follow-ups must skip leads with `email_success` "no".
