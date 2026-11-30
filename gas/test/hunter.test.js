// The Hunter lead source (funeral homes): Discover filters, email choice, the search cap,
// the company list, and the Hunter row in the daily run. A fake Hunter API, no credits.
const test = require('node:test');
const {loadGas, assert} = require('./gas');
const {FakeSpreadsheetApp, FakeProperties, FakeShovels} = require('./fakes');

const company = (domain, organization, total = 5) => ({domain, organization, emails_count: {personal: 2, generic: 1, total}});
const personal = (value, extra = {}) => ({value, type: 'personal', confidence: 80, ...extra});

/** A fake Hunter: Discover returns `companies` minus listed ones; each domain's emails come from `emails`. */
class FakeHunter {
  constructor(companies, emails, credits = 45) {
    Object.assign(this, {companies, emails, credits, calls: [], lists: [], listed: new Set(), searches: [],
                         failOnSearch: null});
    this.fetch = this.fetch.bind(this);
  }

  fetch(url, headers, request) {
    const [, path, query = ''] = url.match(/^https:\/\/api\.hunter\.io\/v2([^?]*)\??(.*)$/);
    const params = Object.fromEntries(new URLSearchParams(query));
    const method = request ? request.method : 'GET';
    const body = request ? JSON.parse(request.body) : {};
    this.calls.push({method, path, params, body, headers});
    const ok = (data, extra = {}) => ({status: 200, headers: extra, body: JSON.stringify({data})});
    if (path === '/account') return ok({requests: {credits: {remaining: this.credits}}, reset_date: '2026-12-04'});
    if (path === '/company-lists' && method === 'GET') return ok({company_lists: this.lists});
    if (path === '/company-lists') {
      this.lists.push({id: 7, name: body.name, type: 'static'});
      return ok({id: 7});
    }
    if (path === '/companies') return ok({id: `id:${body.domain}`});
    if (path === '/company-lists/7/companies') {
      this.listed.add(body.company_id.slice(3));
      return ok({already_in_list: false});
    }
    if (path === '/discover') return ok(this.companies.filter(c => !this.listed.has(c.domain)));
    if (path === '/domain-search') {
      this.searches.push(params.domain);
      if (this.failOnSearch && this.searches.length >= this.failOnSearch) return {status: 500, headers: {}, body: 'boom'};
      const emails = this.emails[params.domain] || [];
      this.credits -= emails.length ? 1 : 0;
      return ok({domain: params.domain, organization: `Org ${params.domain}`, emails},
                {'x-credits-used': emails.length ? '1' : '0'});
    }
    throw new Error(`unfaked ${method} ${path}`);
  }
}

function fresh(companies, emails, credits) {
  const gas = loadGas();
  const ss = gas.setupSheets(new FakeSpreadsheetApp(), new FakeProperties()).spreadsheet;
  const hunter = new FakeHunter(companies, emails, credits);
  const client = new gas.HunterClient('hunter-key', hunter.fetch, () => {});
  return {gas, ss, hunter, client};
}

const FUNERAL = () => [
  company('nysfda.org', 'New York State Funeral Directors Association'),
  company('ccms.edu', 'Commonwealth Institute of Funeral Service'),
  company('nomail.com', 'No Mail Funeral Home', 0),
  company('smithfh.com', 'Smith Funeral Home'),
  company('oakmortuary.com', 'Oak Mortuary'),
  company('hillcemetery.org', 'Hill Cemetery Association'),
  company('lastone.com', 'Last One Chapel'),
];
const EMAILS = {
  'smithfh.com': [personal('info@smithfh.com', {type: 'generic', confidence: 99}),
                  personal('pat@smithfh.com', {confidence: 70, decision_maker: true, position: 'Owner'}),
                  personal('kim@smithfh.com', {confidence: 95, decision_maker: false, position: 'Office Manager'})],
  'oakmortuary.com': [personal('old@oakmortuary.com', {verification: {status: 'invalid'}})],
  'hillcemetery.org': [personal('office@hillcemetery.org', {type: 'generic'})],
  'lastone.com': [personal('lee@lastone.com')],
};
const funeral = gas => gas.CAMPAIGNS.funeral_homes;
const run = (gas, ss, client, maxSearches = 3) => gas.fetchHunterLeads(client, 'funeral_homes', funeral(gas), {
  blocklist: gas.loadBlocklist(ss), knownLeads: gas.loadLeads(ss), maxSearches});

test('Discover never includes Alaska or Hawaii, even for a campaign that forgets them', () => {
  const {gas} = fresh([], {});
  const body = gas.discoverBody_({discover: {keywords: {include: ['bar']}}}, 7);
  assert.deepEqual(body.headquarters_location.exclude, [{country: 'US', state: 'AK'}, {country: 'US', state: 'HI'}]);
  assert.deepEqual(body.company_lists, {exclude: [7]});
  const real = gas.discoverBody_(funeral(gas), 7).headquarters_location;
  assert.deepEqual(real.include, [{country: 'US'}]);
  assert.ok(real.exclude.some(e => e.continent === 'Europe'), 'other continents too (a French company got through once)');
  assert.ok(real.exclude.some(e => e.state === 'HI' && e.country === 'US'), 'a state exclude needs its country');
  assert.equal(funeral(gas).discover.headquarters_location.exclude.some(e => e.state), false, 'the config is not changed');
});

test('email choice: decision maker by title, then personal, then any; never invalid or known', () => {
  const {gas} = fresh([], {});
  const pick = (emails, known = []) => (gas.pickEmail(emails, new Set(known)) || {}).value;
  assert.equal(pick(EMAILS['smithfh.com']), 'pat@smithfh.com');
  assert.equal(pick(EMAILS['smithfh.com'], ['pat@smithfh.com']), 'kim@smithfh.com');
  assert.equal(pick([personal('a@x.com', {decision_maker: true, position: 'Embalmer'}),
                     personal('b@x.com', {confidence: 90})]), 'b@x.com', 'decision maker without the title ranks as personal');
  assert.equal(pick([personal('ceo@x.com', {decision_maker: true, position: 'Chief Executive Officer', confidence: 40}),
                     personal('dir@x.com', {decision_maker: true, position: 'Funeral Director', confidence: 60})]), 'dir@x.com');
  assert.equal(pick(EMAILS['hillcemetery.org']), 'office@hillcemetery.org');
  assert.equal(pick(EMAILS['oakmortuary.com']), undefined);
});

test('free filters skip trade groups, schools and empty domains without a paid search', () => {
  const {gas, ss, hunter, client} = fresh(FUNERAL(), EMAILS);
  const result = run(gas, ss, client);
  assert.deepEqual(result.skipped, {'not a target business': 1, 'school or agency': 1, 'no emails': 1});
  assert.deepEqual(hunter.searches, ['smithfh.com', 'oakmortuary.com', 'hillcemetery.org']);
  assert.equal(client.creditsUsed, 3);
  // Real operators named "Cemetery Association" pass the name filter.
  assert.equal(gas.hunterSkipReason(company('x.org', 'Mt. Elliott Cemetery Association'), funeral(gas),
                                    gas.loadBlocklist(ss), {ids: new Set()}), null);
});

test('leads: domain as contractor_id, blank zip, the campaign set; at most maxSearches credits', () => {
  const {gas, ss, hunter, client} = fresh(FUNERAL(), EMAILS);
  const result = run(gas, ss, client);
  assert.deepEqual(result.leads, [
    {contractor_id: 'smithfh.com', name: 'Org smithfh.com', email: 'pat@smithfh.com', zip_code: '', campaign: 'funeral_homes'},
    {contractor_id: 'hillcemetery.org', name: 'Org hillcemetery.org', email: 'office@hillcemetery.org', zip_code: '',
     campaign: 'funeral_homes'},
  ]);
  assert.deepEqual(result.records.map(r => [r.domain, r.outcome]),
                   [['smithfh.com', 'lead'], ['oakmortuary.com', 'no usable email'], ['hillcemetery.org', 'lead']]);
  assert.equal(result.searches, 3);
  assert.ok(!hunter.searches.includes('lastone.com'), 'past the cap: left for a later run');
  assert.ok(hunter.calls.every(c => c.headers['X-API-KEY'] === 'hunter-key' && !/api_key/.test(c.params)),
            'the key is sent in a header, never the URL');
});

test('every domain looked at goes on the company list, so the next run sees new ones', () => {
  const {gas, ss, hunter, client} = fresh(FUNERAL(), EMAILS);
  run(gas, ss, client);
  assert.deepEqual([...hunter.listed].sort(), ['ccms.edu', 'hillcemetery.org', 'nomail.com', 'nysfda.org',
                                                'oakmortuary.com', 'smithfh.com']);
  assert.equal(hunter.lists.length, 1);
  const second = run(gas, ss, client);
  assert.equal(hunter.lists.length, 1, 'the list is found by name, not made again');
  assert.deepEqual(second.leads.map(l => l.contractor_id), ['lastone.com']);
  assert.equal(hunter.searches.filter(d => d === 'smithfh.com').length, 1, 'no domain is paid for twice');
});

test('domains and emails already in the leads tab, and blocklisted ones, are skipped for free', () => {
  const {gas, ss, hunter, client} = fresh(FUNERAL(), EMAILS);
  gas.appendLeads(ss, [{contractor_id: 'smithfh.com', email: 'x@smithfh.com', campaign: 'funeral_homes'}]);
  ss.getSheetByName('blocklist').getRange(2, 1).setValues([['Oak Mortuary']]);
  const result = run(gas, ss, client);
  assert.equal(result.skipped['already a lead'], 1);
  assert.equal(result.skipped.blocklisted, 1);
  assert.deepEqual(hunter.searches, ['hillcemetery.org', 'lastone.com']);
});

test('a failed search keeps the leads already paid for', () => {
  const {gas, ss, hunter, client} = fresh(FUNERAL(), EMAILS);
  hunter.failOnSearch = 2;
  let error;
  try { run(gas, ss, client); } catch (e) { error = e; }
  assert.match(error.message, /Hunter .*domain-search still failing/);
  assert.deepEqual(error.partial.leads.map(l => l.contractor_id), ['smithfh.com']);
});

// The daily run with both sources: the Shovels fake has data, the Hunter fake has funeral homes.
function daily({credits = 45, hunterFails = false, killSwitch = 'yes'} = {}) {
  const {gas, ss, hunter, client} = fresh(FUNERAL(), EMAILS, credits);
  ss.getSheetByName('kill_switch').getRange(2, 1).setValues([[killSwitch]]);
  if (hunterFails) hunter.fetch = () => ({status: 401, headers: {}, body: 'bad key'});
  const sent = [];
  const archived = [];
  const shovels = new FakeShovels();
  const run = () => gas.runDaily_(ss, new gas.ShovelsClient('k', shovels.fetch), {
    today: '2026-10-21', now: () => '2026-10-21 07:05', checkBounces: () => {},
    send: leads => { sent.push(...leads); return leads.map(l => ({contractor_id: l.contractor_id, campaign: l.campaign})); },
    hunter: (log, archive) => gas.ingestHunter_(ss, new gas.HunterClient('k', hunter.fetch), log, archive),
    hunterArchive: records => { archived.push(...records); return {saved: records.length, error: ''}; },
  });
  const rows = () => {
    const [header, ...lines] = ss.getSheetByName('run_log').rows();
    return lines.map(line => Object.fromEntries(header.map((h, i) => [h, line[i]])));
  };
  return {gas, ss, hunter, run, rows, sent, archived};
}

test('daily run: one run_log row per source, Hunter credits and sends counted on its own row', () => {
  const {gas, run, rows, sent, archived, hunter} = daily();
  run();
  const [shovels, hunterRow] = rows();
  assert.equal(shovels.source, 'shovels');
  assert.deepEqual(hunterRow, {ran_at: '2026-10-21 07:05', ingested: 'yes', credits_used: String(gas.HUNTER_SEARCHES_PER_RUN),
    credits_remaining: String(45 - gas.HUNTER_SEARCHES_PER_RUN), leads: '3', emails_sent: '3', note: '', source: 'hunter'});
  assert.equal(shovels.emails_sent, String(sent.filter(l => l.campaign !== 'funeral_homes').length));
  assert.equal(archived.length, gas.HUNTER_SEARCHES_PER_RUN, 'one Drive record per Hunter search');
  assert.equal(hunter.searches.length, gas.HUNTER_SEARCHES_PER_RUN);
});

test('daily run: fewer Hunter credits than the cap searches only what is left; none skips Hunter', () => {
  const low = daily({credits: 2});
  low.run();
  assert.equal(low.hunter.searches.length, 2);
  const none = daily({credits: 0});
  none.run();
  assert.equal(none.hunter.searches.length, 0);
  const row = none.rows()[1];
  assert.equal(row.ingested, 'no');
  assert.match(row.note, /no Hunter credits left \(resets 2026-12-04\): skipped/);
});

test('daily run: a Hunter failure is noted and the Shovels leads still go out', () => {
  const {run, rows, sent} = daily({hunterFails: true});
  run();
  const [shovels, hunterRow] = rows();
  assert.equal(shovels.note, '');
  assert.ok(sent.length > 0 && Number(shovels.emails_sent) === sent.length);
  assert.match(hunterRow.note, /Hunter credit check failed, skipped: Hunter HTTP 401/);
});

test('daily run: the kill switch stops Hunter too, and both rows say so', () => {
  const {hunter, run, rows} = daily({killSwitch: 'no'});
  run();
  assert.equal(hunter.calls.length, 0);
  assert.deepEqual(rows().map(r => [r.source, r.note]), [['shovels', 'kill switch is not "yes": nothing done'],
                                                         ['hunter', 'kill switch is not "yes": nothing done']]);
});

test('templates: each lead gets its campaign\'s row; a campaign with no row waits, unsent', () => {
  const {gas, ss} = fresh([], {});
  const templates = gas.loadTemplates(ss);
  assert.deepEqual(Object.keys(templates), ['contractors', 'funeral_homes']);
  gas.checkTemplate(templates.funeral_homes);
  assert.match(templates.funeral_homes.body, /no thanks/);
  assert.match(templates.funeral_homes.body, /El Monte, CA 91732/);
  assert.doesNotMatch(templates.funeral_homes.body, /\{(state|city|a_project_type|project_type)\}/,
                      'Hunter leads have no permit, state or city');
  const outbox = [];
  const result = gas.sendEmails(
    [{contractor_id: 'C1', email: 'a@shop.com', name: 'Shop'},
     {contractor_id: 'smithfh.com', email: 'pat@smithfh.com', name: 'Smith Funeral Home', campaign: 'funeral_homes'},
     {contractor_id: 'bar.com', email: 'x@bar.com', campaign: 'bars'}],
    templates, gas.loadBlocklist(ss), (to, subject) => { outbox.push([to, subject]); return 't'; },
    {now: () => 'now', maxEmails: 20});
  assert.deepEqual(outbox, [['a@shop.com', 'Light fixtures for your project in your area'],
                            ['pat@smithfh.com', 'Lighting for Smith Funeral Home']]);
  assert.deepEqual(result.noTemplate, ['bar.com']);
  assert.deepEqual(result.sent.map(s => s.campaign), ['contractors', 'funeral_homes']);
});

test('a template row with a blank campaign is the contractors one (the live Sheet before campaigns)', () => {
  const {gas, ss} = fresh([], {});
  const sheet = ss.getSheetByName('template');
  sheet.getRange(2, 1, 2, 1).setValues([[''], ['funeral_homes']]);
  assert.match(gas.loadTemplate(ss).subject, /\{state\}/);
  assert.equal(gas.loadTemplate(ss, 'funeral_homes').subject, 'Lighting for {company}');
  assert.throws(() => gas.loadTemplate(ss, 'bars'), /campaign "bars"/);
});
