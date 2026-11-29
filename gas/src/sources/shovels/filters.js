/** Decide whether a contractor is a usable lead: shipping, size, industry, blocklist and email checks. */

// Contractors with this many lifetime permits or more are national/large firms (e.g. Tesla
// has ~75k), not the small shops we're pitching to.
const MAX_CONTRACTOR_PERMITS = 500;
// A free-mail primary_email (Gmail, Yahoo...) is a small-business signal that national firms
// never show, so it lifts the "too large" limit up to this hard ceiling. Seen: an HVAC shop on
// Gmail with 1170 permits averaging about $172 each (docs/ingestion.md, "Lead quality").
const FREE_EMAIL_MAX_CONTRACTOR_PERMITS = 5000;
const FREE_EMAIL_DOMAINS = new Set(['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'live.com',
                                    'msn.com', 'aol.com', 'icloud.com']);
// Mechanical-trade permit tags. A contractor whose matched permits carry only these (tag_tally is
// scoped to the search) is an HVAC or plumbing shop, not a fixture buyer. The GC search lets them
// through when a state's license class is generic (e.g. TN "Contractor").
const MECHANICAL_TAGS = new Set(['hvac', 'heat_pump', 'plumbing', 'water_heater', 'gas']);
// Industries that don't buy decorative fixtures, by the contractor's NAICS and SIC codes
// (docs/ingestion.md, "Industry codes"). Both fields are usually null; a null passes.
const EXCLUDED_NAICS = new Set([
  '339950',  // signs
  '561621',  // security systems and alarms
  '236220',  // commercial and institutional building
  '236210',  // industrial building
  '237130',  // power and communication lines
  '423610',  // electrical equipment wholesalers
]);
const EXCLUDED_SIC = new Set(['3993', '7382', '1542', '1541', '1623', '5063']);  // same industries, older codes
const JUNK_EMAIL_LOCALPARTS = new Set(['no', 'none', 'na', 'n/a', 'noemail', 'test', 'null']);
// JoJoSpring can't ship to these states, so contractors there are never leads.
const UNSHIPPABLE_STATES = new Set(['AK', 'HI']);

/** Uppercase, '&' -> 'AND', other punctuation dropped, so "AT&T" matches "A T & T"-style variants. */
function normalizeName_(name) {
  name = String(name || '').toUpperCase().replace(/&/g, ' AND ');
  return name.replace(/[^A-Z0-9 ]+/g, '').split(/\s+/).filter(Boolean).join(' ');
}

/** Big companies and email domains to never pitch. Build one with store.loadBlocklist(). */
class Blocklist {
  constructor(companies, emailDomains) {
    const names = [...new Set((companies || []).map(normalizeName_).filter(Boolean))].sort();
    const escaped = names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    // Whole-word match so "ADT SOLAR" doesn't block "BRADT SOLAR".
    this.names = names.length ? new RegExp(`\\b(${escaped.join('|')})\\b`) : null;
    this.emailDomains = new Set((emailDomains || []).map(d => String(d).trim().toLowerCase()));
  }

  blocksCompany(contractor) {
    if (!this.names) return false;
    return ['business_name', 'name', 'dba'].some(field => this.names.test(normalizeName_(contractor[field])));
  }
}

/**
 * Whether the contractor's NAICS or SIC code is an excluded industry. Each field should hold
 * one code, but a list is split on commas, like Shovels' `email` field, just in case.
 */
function inExcludedIndustry_(contractor) {
  const codes = field => String(contractor[field] === null || contractor[field] === undefined ? '' : contractor[field])
    .split(/[,;\s]+/).filter(Boolean);
  return codes('naics').some(code => EXCLUDED_NAICS.has(code)) || codes('sic').some(code => EXCLUDED_SIC.has(code));
}

/** Whether every tag in the contractor's tag_tally is a mechanical trade. An empty tally passes. */
function mechanicalOnly_(contractor) {
  const tags = Object.keys(contractor.tag_tally || {});
  return tags.length > 0 && tags.every(tag => MECHANICAL_TAGS.has(tag));
}

/** Why this contractor isn't a usable lead, or null if it is. */
function skipReason(contractor, maxContractorPermits, blocklist) {
  // Permits are searched per state, but the contractor's own address is where we'd ship.
  if (UNSHIPPABLE_STATES.has(String((contractor.address || {}).state || '').toUpperCase())) {
    return 'unshippable state';
  }
  const email = String(contractor.primary_email || '').trim().toLowerCase();
  const at = email.indexOf('@');
  const local = at === -1 ? email : email.slice(0, at);
  const domain = at === -1 ? '' : email.slice(at + 1);
  const permitLimit = FREE_EMAIL_DOMAINS.has(domain)
    ? Math.max(maxContractorPermits, FREE_EMAIL_MAX_CONTRACTOR_PERMITS) : maxContractorPermits;
  if ((contractor.permit_count || 0) >= permitLimit) return 'too large';
  if (inExcludedIndustry_(contractor)) return 'excluded industry';
  if (mechanicalOnly_(contractor)) return 'mechanical only';
  if (blocklist.blocksCompany(contractor)) return 'blocklisted company';
  if (!local || domain.indexOf('.') === -1) return 'no primary email';
  // .gov addresses are permit offices and other agencies, not contractors.
  if (blocklist.emailDomains.has(domain) || domain.endsWith('.gov') || JUNK_EMAIL_LOCALPARTS.has(local)) {
    return 'blocked email';
  }
  return null;
}
