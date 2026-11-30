/**
 * The fake outside world a dry run talks to: Shovels, Hunter, DNS and a Gmail mailbox, plus a fake
 * Sheet for running the dry run offline (npm run dry-run). Nothing here is real, and every
 * fake name and address says "fake" so a stray one is easy to spot.
 *
 * request(url) answers HTTP and throws for any host it doesn't fake, so a dry run can never
 * reach a real service. A new outside call (a new API, a new Shovels endpoint) needs a
 * fake route here; until it has one the dry run reports it as an unfaked call.
 */

// Kinds of contractor the fake Shovels returns, in rotation, so a run sees each filter at work.
// The Sheet's blocklist and filters.js decide what happens to each; nothing here is hard-wired.
const FAKE_CONTRACTOR_KINDS = [
  {label: 'small shop doing remodels', make: n => ({
    business_name: `FAKE BRIGHT SPARK ELECTRIC ${n}`, primary_email: `office@fake-brightspark-${n}.example`,
    permit_count: 40, tag_tally: {electrical: 12, remodel: 6, kitchen: 2}})},
  {label: 'residential remodeler (GC search)', make: n => ({
    business_name: `FAKE HOMETOWN REMODELING ${n}`, primary_email: `owner@fake-hometown-${n}.example`,
    classification_derived: ['general_building_contractor'], permit_count: 35,
    tag_tally: {remodel: 9, kitchen: 4, bathroom: 3}})},
  {label: 'new-construction electrician', make: n => ({
    business_name: `FAKE NEWBUILD WIRING ${n} LLC`, primary_email: `jobs@fake-newbuild-${n}.example`,
    permit_count: 120, tag_tally: {electrical: 30, new_construction: 14}})},
  {label: 'sign company (excluded industry code)', make: n => ({
    business_name: `FAKE BRIGHT SIGNS ${n} INC`, primary_email: `signs@fake-brightsigns-${n}.example`,
    permit_count: 90, naics: '339950', sic: '3993', tag_tally: {electrical: 40}})},
  {label: 'ADU builder (GC search)', make: n => ({
    business_name: `FAKE BACKYARD ADU BUILDERS ${n}`, primary_email: `build@fake-backyardadu-${n}.example`,
    classification_derived: ['general_building_contractor'], permit_count: 22,
    tag_tally: {adu: 5, new_construction: 5, addition: 2}})},
  {label: 'GC that also roofs (excluded by Shovels, never returned)', make: n => ({
    business_name: `FAKE ROOF AND BUILD ${n}`, primary_email: `info@fake-roofbuild-${n}.example`,
    classification_derived: ['general_building_contractor', 'roofing'], permit_count: 50, tag_tally: {roofing: 20}})},
  {label: 'commercial builder (GC search, excluded industry code)', make: n => ({
    business_name: `FAKE TOWER BUILDERS ${n}`, primary_email: `bids@fake-tower-${n}.example`,
    classification_derived: ['general_building_contractor'], naics: '236220', permit_count: 300,
    tag_tally: {new_construction: 40}})},
  {label: 'fire sprinkler company (still passes: tag excludes drop permits, not contractors)', make: n => ({
    business_name: `FAKE FIRE SPRINKLER CO ${n}`, primary_email: `service@fake-sprinkler-${n}.example`,
    permit_count: 60, tag_tally: {electrical: 5, fire_sprinkler: 20}})},
  {label: 'permit-service email (blocklisted domain)', make: n => ({
    business_name: `FAKE PERMIT RUNNER ${n}`, primary_email: `fake${n}@ipermitca.com`,
    permit_count: 80, tag_tally: {electrical: 9}})},
  {label: 'based in Hawaii (unshippable)', make: n => ({
    business_name: `FAKE ALOHA ELECTRIC ${n}`, primary_email: `info@fake-aloha-${n}.example`,
    permit_count: 25, tag_tally: {electrical: 7}, address: {city: 'FAKE HONOLULU', state: 'HI', zip_code: '96800'}})},
  {label: 'domain with no mail server', make: n => ({
    business_name: `FAKE DEAD DOMAIN ELECTRIC ${n}`, primary_email: `owner@fake-nomx-${n}.example`,
    permit_count: 15, tag_tally: {electrical: 4, remodel: 1}})},
  {label: 'national firm (too large)', make: n => ({
    business_name: `FAKE MEGACORP ELECTRICAL ${n}`, primary_email: `bids@fake-megacorp-${n}.example`,
    permit_count: 9000, tag_tally: {electrical: 900}})},
  {label: 'HVAC shop labeled a GC (mechanical only)', make: n => ({
    business_name: `FAKE COOL AIR HVAC ${n} LLC`, primary_email: `fakecoolair${n}@fake-freemail.example`,
    classification_derived: ['general_building_contractor'], permit_count: 30, tag_tally: {hvac: 1}})},
  {label: 'no email on file', make: n => ({
    business_name: `FAKE NO EMAIL ELECTRIC ${n}`, primary_email: '',
    permit_count: 10, tag_tally: {electrical: 3}})},
];

// Kinds of company the fake Hunter Discover returns, in this order, so a run sees each Hunter
// filter at work. campaigns.js and sources/hunter/leads.js decide what happens to each.
const FAKE_HUNTER_KINDS = [
  {label: 'state funeral directors association (name filter)', organization: 'Fake State Funeral Directors Association',
   domain: 'fake-fda.example', emails: []},
  {label: 'mortuary school (.edu)', organization: 'Fake College of Mortuary Science', domain: 'fake-mortuary.edu', emails: []},
  {label: 'family funeral home, owner listed', organization: 'Fake Family Funeral Home', domain: 'fake-familyfh.example',
   emails: [{value: 'info@fake-familyfh.example', type: 'generic', confidence: 95},
            {value: 'jane@fake-familyfh.example', type: 'personal', confidence: 88, decision_maker: true,
             position: 'Owner and Funeral Director'},
            {value: 'sam@fake-familyfh.example', type: 'personal', confidence: 93, decision_maker: false,
             position: 'Office Manager'}]},
  {label: 'cemetery, generic email only', organization: 'Fake Hillside Cemetery Association', domain: 'fake-hillside.example',
   emails: [{value: 'office@fake-hillside.example', type: 'generic', confidence: 90}]},
  {label: 'mortuary with an invalid address only', organization: 'Fake Valley Mortuary', domain: 'fake-valley.example',
   emails: [{value: 'old@fake-valley.example', type: 'personal', confidence: 70, verification: {status: 'invalid'}}]},
  {label: 'funeral home on a dead domain', organization: 'Fake Lakeside Funeral Home', domain: 'fake-nomx-lakeside.example',
   emails: [{value: 'director@fake-nomx-lakeside.example', type: 'personal', confidence: 80, decision_maker: true,
             position: 'Funeral Director'}]},
  {label: 'cremation service (past the cap: waits for a later run)', organization: 'Fake Simple Cremation',
   domain: 'fake-cremation.example', emails: [{value: 'care@fake-cremation.example', type: 'generic', confidence: 85}]},
];

// Fake contractors per state per day, and how many days behind "today" the newest fake permits are
// (real Shovels data runs ~9 days late; see docs/ingestion.md).
const FAKE_CONTRACTORS_PER_DAY = 5;
const FAKE_DATA_LAG_DAYS = 9;

/**
 * options: {creditLimit, creditsUsed, hunterCredits, mailbox: [messages searchMail can find]}.
 * Returns {request(url, headers, request) -> {response, description, group}, searchMail(query, max), billed, hunter}.
 */
function fakeWorld_(today, options) {
  options = options || {};
  const world = {
    creditLimit: options.creditLimit || 500,
    creditsUsed: options.creditsUsed === undefined ? 400 : options.creditsUsed,
    newestDay: addDays(today, -FAKE_DATA_LAG_DAYS),
    oldestDay: addDays(today, -60),
    mailbox: options.mailbox || [],
    billed: 0,
    hunter: {credits: options.hunterCredits === undefined ? 45 : options.hunterCredits, lists: [], companies: {}},
  };

  /** The fake contractors with a permit in `state` on `day`, sorted by id like the real API. */
  world.contractorsOn = (state, day) => {
    if (day > world.newestDay || day < world.oldestDay) return [];
    const age = Math.round((Date.parse(world.newestDay) - Date.parse(day)) / 86400000);
    const stateIndex = Math.max(0, US_STATES.indexOf(state));
    const list = [];
    for (let k = 0; k < FAKE_CONTRACTORS_PER_DAY; k++) {
      const n = age * FAKE_CONTRACTORS_PER_DAY + k + 1;
      const kind = FAKE_CONTRACTOR_KINDS[(n - 1 + stateIndex) % FAKE_CONTRACTOR_KINDS.length];
      const made = kind.make(n);
      list.push(Object.assign({
        id: `FAKE-${state}-${day.replace(/-/g, '')}-${k + 1}`,
        name: made.business_name,
        primary_phone: '+15550100000',
        classification_derived: ['electrical'],
        address: {city: 'FAKE CITY', state: state, zip_code: '00000'},
        fake_kind: kind.label,
      }, made));
    }
    return list;
  };

  world.request = (url, headers, request) => {
    const parsed = parseUrl_(url);
    if (parsed.host === 'api.shovels.ai') return fakeShovels_(world, parsed.path.replace(/^\/v2/, ''), parsed.params);
    if (parsed.host === 'api.hunter.io') {
      return fakeHunter_(world.hunter, request ? request.method : 'GET', parsed.path.replace(/^\/v2/, ''),
                         parsed.params, request ? JSON.parse(request.body || '{}') : {});
    }
    if (parsed.host === 'dns.google') return fakeDns_(parsed.params.name);
    throw new Error(`dry run: no fake for ${parsed.host}${parsed.path}. Add one to src/dryrun/fake_world.js ` +
                    'so dry runs never reach a real service.');
  };

  world.searchMail = (query, max) => world.mailbox.slice(0, max);
  return world;
}

function fakeShovels_(world, path, params) {
  const json = (body, headers) => ({status: 200, headers: headers || {}, body: JSON.stringify(body)});
  if (path === '/usage') {
    const used = world.creditsUsed + world.billed;
    return {response: json({credits_used: used, credit_limit: world.creditLimit, is_over_limit: used >= world.creditLimit}),
            description: `Shovels /usage: ${world.creditLimit - used} credits left (free)`};
  }
  if (path === '/meta/coverage') {
    let total = 0;
    for (let day = params.date_from; day <= params.date_to; day = addDays(day, 1)) {
      total += world.contractorsOn(params.geo_id, day).length;
    }
    return {response: json({items: [{field: 'fees', tier: 'missing', permits_total: total}]}),
            description: `Shovels /meta/coverage ${params.geo_id}: checking which days have permits (free)`,
            group: `coverage ${params.geo_id}`};
  }
  if (path === '/contractors/search') {
    const size = Number(params.size);
    // Classifications combine with AND and "-" excludes, as on the real API. Tag and property
    // filters apply to permits, which the fake doesn't model, so they pass everything.
    const wanted = [].concat(params.contractor_classification_derived || []);
    const matches = c => wanted.every(w => (w.charAt(0) === '-' ? c.classification_derived.indexOf(w.slice(1)) === -1
                                                                : c.classification_derived.indexOf(w) !== -1));
    const all = [];
    for (let day = params.permit_from; day <= params.permit_to; day = addDays(day, 1)) {
      all.push(...world.contractorsOn(params.geo_id, day).filter(matches));
    }
    const rest = all.sort((a, b) => (a.id < b.id ? -1 : 1)).filter(c => c.id > (params.cursor || ''));
    const page = rest.slice(0, size);
    world.billed += page.length;
    const remaining = world.creditLimit - world.creditsUsed - world.billed;
    const headers = page.length ? {'x-credits-request': String(page.length), 'x-credits-remaining': String(remaining)} : {};
    const day = params.permit_from === params.permit_to ? params.permit_from : `${params.permit_from}..${params.permit_to}`;
    return {
      response: json({items: page, next_cursor: rest.length > page.length ? page[page.length - 1].id : null}, headers),
      description: `Shovels /contractors/search ${params.geo_id} ${day} size=${size}: ${page.length} contractors, ` +
        `would cost ${page.length} credits` + page.map(c => `\n      ${c.id} ${c.name} <${c.primary_email}>: ${c.fake_kind}`).join(''),
    };
  }
  return {response: {status: 404, headers: {}, body: '{"detail":"Not Found"}'},
          description: `Shovels ${path}: not faked, answered 404. Add a fake to src/dryrun/fake_world.js`};
}

/**
 * Hunter: free /account, /discover, /companies and /company-lists, and the paid /domain-search.
 * Discover leaves out companies on the excluded lists, like the real API, so the dry run shows
 * the company list doing its job. state: {credits, lists: [{id, name, domains}], companies}.
 */
function fakeHunter_(state, method, path, params, body) {
  const json = (data, status, headers) => ({status: status || 200, headers: headers || {}, body: JSON.stringify({data})});
  const listOf = id => state.lists.filter(list => String(list.id) === String(id))[0];
  const listed = 'Hunter: save companies and add them to the campaign\'s list (free)';
  if (path === '/account') {
    return {response: json({plan_name: 'Fake', reset_date: '2099-01-01',
                            requests: {credits: {used: 0, available: 50, remaining: state.credits}}}),
            description: `Hunter /account: ${state.credits} credits left (free)`};
  }
  if (path === '/discover') {
    const lists = (body.company_lists || {}).exclude || [];
    const excluded = new Set([].concat(...lists.map(id => (listOf(id) || {domains: []}).domains)));
    const states = ((body.headquarters_location || {}).exclude || []).map(e => e.state).filter(Boolean);
    const kinds = FAKE_HUNTER_KINDS.filter(kind => !excluded.has(kind.domain));
    const found = kinds.map(kind => ({
      domain: kind.domain, organization: kind.organization,
      emails_count: {personal: kind.emails.filter(e => e.type === 'personal').length,
                     generic: kind.emails.filter(e => e.type !== 'personal').length, total: kind.emails.length || 3}}));
    return {response: json(found),
            description: `Hunter /discover (excluding ${states.join(', ') || 'no states'}): ${found.length} companies (free)` +
              kinds.map(k => `\n      ${k.domain} ${k.organization}: ${k.label}`).join('')};
  }
  if (path === '/company-lists' && method === 'GET') {
    return {response: json({company_lists: state.lists.map(l => ({id: l.id, name: l.name, type: 'static'}))}),
            description: 'Hunter /company-lists: find the campaign\'s list (free)'};
  }
  if (path === '/company-lists' && method === 'POST') {
    const list = {id: 900 + state.lists.length, name: body.name, domains: []};
    state.lists.push(list);
    return {response: json({id: list.id, name: list.name, type: 'static'}, 201),
            description: `Hunter: create company list "${body.name}" (free)`};
  }
  if (path === '/companies') {
    if (!state.companies[body.domain]) state.companies[body.domain] = 5000 + Object.keys(state.companies).length;
    return {response: json({id: state.companies[body.domain], domain: body.domain}, 201),
            description: listed, group: 'hunter list'};
  }
  const add = path.match(/^\/company-lists\/(\d+)\/companies$/);
  if (add) {
    const list = listOf(add[1]);
    const domain = Object.keys(state.companies).filter(d => state.companies[d] === body.company_id)[0];
    if (list && domain && list.domains.indexOf(domain) === -1) list.domains.push(domain);
    return {response: json({id: body.company_id, domain, already_in_list: false}, 201),
            description: listed, group: 'hunter list'};
  }
  if (path === '/domain-search') {
    const kind = FAKE_HUNTER_KINDS.filter(k => k.domain === params.domain)[0];
    const emails = kind ? kind.emails : [];
    const cost = emails.length ? 1 : 0;
    state.credits -= cost;
    return {response: json({domain: params.domain, organization: kind ? kind.organization : '', emails}, 200,
                           {'x-credits-used': String(cost)}),
            description: `Hunter /domain-search ${params.domain}: ${emails.length} emails, would cost ${cost} credit(s)` +
              emails.map(e => `\n      ${e.value} (${e.type}${e.position ? `, ${e.position}` : ''}, ${e.confidence}%)`).join('')};
  }
  return {response: {status: 404, headers: {}, body: '{"errors":[{"id":"not_found","code":404}]}'},
          description: `Hunter ${method} ${path}: not faked, answered 404. Add a fake to src/dryrun/fake_world.js`};
}

/** Every fake domain has a mail server except fake-nomx-* ones. Real domains (from a copied Sheet) do too. */
function fakeDns_(domain) {
  const dead = /^fake-nomx-/.test(String(domain));
  const body = dead ? {Status: 3} : {Status: 0, Answer: [{type: 15, data: '10 mx.fake.example.'}]};
  return {response: {status: 200, headers: {}, body: JSON.stringify(body)},
          description: `DNS MX lookup ${domain}: ${dead ? 'no mail server' : 'has a mail server'}`};
}

/** 'https://host/path?a=1&a=2&b=x' -> {host, path, params: {a: ['1', '2'], b: 'x'}}. Apps Script has no URL class. */
function parseUrl_(url) {
  const match = String(url).match(/^https?:\/\/([^/?#]+)([^?#]*)(?:\?([^#]*))?/);
  if (!match) throw new Error(`dry run: can't parse URL ${url}`);
  const params = {};
  (match[3] || '').split('&').filter(Boolean).forEach(part => {
    const [key, value] = part.split('=').map(s => decodeURIComponent(s.replace(/\+/g, ' ')));
    if (key in params) params[key] = [].concat(params[key], value || '');
    else params[key] = value || '';
  });
  return {host: match[1].toLowerCase(), path: match[2] || '/', params};
}

/**
 * A fake Sheet built by setupSheets() from SCHEMA, so it has every tab and column the code
 * expects, filled with: the seed template with each [placeholder] filled with fake text,
 * the kill switch at "yes", and three leads from "earlier runs" (one delivered, one whose
 * email bounced, one never emailed). Returns {spreadsheet, mailbox} where mailbox holds
 * the bounce notice for the bounced lead.
 */
function fakeSpreadsheet_(today) {
  const properties = {values: {}, getProperty(k) { return this.values[k] || null; },
                      setProperty(k, v) { this.values[k] = String(v); return this; }};
  const spreadsheet = setupSheets(new MemorySpreadsheetApp('America/Los_Angeles'), properties).spreadsheet;

  const template = spreadsheet.getSheetByName('template');
  const header = readHeader(template);
  const height = template.getLastRow() - 1;
  const values = template.getRange(2, 1, height, header.length).getValues()
    .map(line => line.map(v => String(v).replace(/\[([^\]\n]+)\]/g, (m, what) => `(fake ${what})`)));
  template.getRange(2, 1, height, header.length).setValues(values);
  setOutreachEnabled(spreadsheet, true);

  const earlier = `${addDays(today, -3)} 07:12`;
  appendLeads(spreadsheet, [
    {contractor_id: 'FAKE-OLD-1', name: 'FAKE EARLIER ELECTRIC 1', email: 'hello@fake-earlier-1.example',
     zip_code: '00000', emailed_at: earlier, thread_id: 'fake-thread-old-1'},
    {contractor_id: 'FAKE-OLD-2', name: 'FAKE EARLIER ELECTRIC 2', email: 'gone@fake-earlier-2.example',
     zip_code: '00000', emailed_at: earlier, thread_id: 'fake-thread-old-2'},
    {contractor_id: 'FAKE-OLD-3', name: 'FAKE NEVER EMAILED ELECTRIC 3', email: 'later@fake-earlier-3.example',
     zip_code: '00000'},
  ]);
  const mailbox = [{threadId: 'fake-thread-old-2', from: 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>',
                    subject: 'Delivery Status Notification (Failure)', failedRecipients: 'gone@fake-earlier-2.example',
                    body: "Your message wasn't delivered to gone@fake-earlier-2.example (fake bounce)."}];
  return {spreadsheet, mailbox};
}
