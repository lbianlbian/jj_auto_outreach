/**
 * Hunter as a lead source: Discover finds companies (free), a few of them get a Domain
 * Search (paid), and the best email at each becomes a lead. See docs/hunter.md.
 *
 * Leads go in the same leads tab as Shovels ones, with contractor_id = the company's domain,
 * zip_code blank and campaign set. A Hunter company list per campaign records every domain
 * looked at, searched or skipped, and Discover is told to leave it out, so no domain is
 * searched (paid) twice and skipped ones stop coming back.
 */

// Position words that mark the person who decides on a purchase at a small business.
const DECISION_POSITION = /\b(director|owner|chief)\b/i;

/**
 * The Discover request for a campaign: its filters, the campaign's company list left out,
 * and Alaska and Hawaii excluded whatever the campaign says (JoJoSpring can't ship there).
 */
function discoverBody_(campaign, listId) {
  const body = JSON.parse(JSON.stringify(campaign.discover || {}));
  const location = body.headquarters_location = body.headquarters_location || {include: [{country: 'US'}]};
  location.exclude = (location.exclude || []).concat(
    [...UNSHIPPABLE_STATES].map(state => ({country: 'US', state})));
  body.company_lists = {exclude: [listId]};
  return body;
}

/**
 * Why a Discover company isn't worth a Domain Search, or null if it is. All free checks.
 * known: {ids: Set of contractor_ids already in the leads tab}.
 */
function hunterSkipReason(company, campaign, blocklist, known) {
  const domain = String(company.domain || '').trim().toLowerCase();
  if (!domain) return 'no domain';
  if (known.ids.has(domain)) return 'already a lead';
  if (/\.(edu|gov)$/.test(domain)) return 'school or agency';
  if (!(Number((company.emails_count || {}).total) > 0)) return 'no emails';
  if (campaign.skipNames && campaign.skipNames.test(String(company.organization || ''))) return 'not a target business';
  if (blocklist.blocksCompany({name: company.organization}) || blocklist.emailDomains.has(domain)) return 'blocklisted';
  return null;
}

/**
 * The email to send to from a Domain Search's emails, or null. In order: a personal address
 * of a decision maker whose position says director, owner or chief; then any personal
 * address; then any address. Highest confidence first within each. Addresses Hunter
 * verified as invalid, and ones already in the leads tab, are never picked.
 */
function pickEmail(emails, knownEmails) {
  const rank = email => {
    if (email.type !== 'personal') return 2;
    return email.decision_maker === true && DECISION_POSITION.test(String(email.position || '')) ? 0 : 1;
  };
  const usable = (emails || []).filter(email => email.value &&
    (email.verification || {}).status !== 'invalid' && !knownEmails.has(String(email.value).toLowerCase()));
  usable.sort((a, b) => rank(a) - rank(b) || (Number(b.confidence) || 0) - (Number(a.confidence) || 0));
  return usable[0] || null;
}

/**
 * Up to options.maxSearches Domain Searches (= credits) for one campaign. Returns
 * {leads, records, skipped, searches}: leads for the leads tab, one record per domain
 * searched (for the Drive archive), and counts of free skips by reason.
 * options: {blocklist, knownLeads (leads-tab rows), maxSearches}.
 * On a failure the error carries e.partial = {leads, records} for what was already paid for.
 */
function fetchHunterLeads(client, campaignName, campaign, options) {
  const {blocklist, knownLeads, maxSearches} = options;
  const known = {
    ids: new Set(knownLeads.map(row => String(row.contractor_id).toLowerCase())),
    emails: new Set(knownLeads.map(row => String(row.email || '').toLowerCase()).filter(Boolean)),
  };
  const leads = [];
  const records = [];
  const skipped = {};
  let searches = 0;
  try {
    if (!(maxSearches > 0)) return {leads, records, skipped, searches};
    const listId = client.companyListId(campaign.companyList);
    const companies = client.discover(discoverBody_(campaign, listId));
    for (const company of companies) {
      if (searches >= maxSearches) break;
      const domain = String(company.domain || '').trim().toLowerCase();
      const reason = hunterSkipReason(company, campaign, blocklist, known);
      if (reason) {
        skipped[reason] = (skipped[reason] || 0) + 1;
        // Listed so Discover stops returning it. Free; companies past the cap wait for a later run.
        if (domain) client.addToCompanyList(listId, domain);
        continue;
      }
      const found = client.domainSearch(domain);
      searches++;
      // Listed right after the search, so a failure later in the run can't make us pay for it twice.
      client.addToCompanyList(listId, domain);
      const email = pickEmail(found.emails, known.emails);
      const emailDomain = email ? emailDomain_(email.value) : '';
      let outcome = 'lead';
      if (!email) outcome = 'no usable email';
      else if (blocklist.emailDomains.has(emailDomain)) outcome = 'blocklisted email domain';
      if (outcome === 'lead') {
        leads.push({contractor_id: domain, name: found.organization || company.organization || '',
                    email: String(email.value).toLowerCase(), zip_code: '', campaign: campaignName});
        known.ids.add(domain);
        known.emails.add(String(email.value).toLowerCase());
      }
      records.push({campaign: campaignName, domain, outcome, picked: email ? email.value : '', company,
                    domain_search: found});
    }
  } catch (e) {
    e.partial = {leads, records};
    throw e;
  }
  console.log(`${campaignName}: ${searches} Hunter searches, ${leads.length} leads, skipped: ${JSON.stringify(skipped)}`);
  return {leads, records, skipped, searches};
}
