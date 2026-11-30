/**
 * Campaigns: who gets emailed, where their leads come from and which template row they get.
 * Each lead row and each template row carries a `campaign` value; a blank one means
 * DEFAULT_CAMPAIGN, so rows written before campaigns existed stay with the contractors.
 * run_log rows carry the campaign's `source` instead, since credits belong to a source.
 *
 * A new campaign on an existing source is an entry here plus a template row in the Sheet.
 * A new source also gets its own folder under sources/ and a step in daily.js.
 */

const DEFAULT_CAMPAIGN = 'contractors';

const CAMPAIGNS = {
  // Electricians and GCs who just filed permits (sources/shovels/, configured in daily.js).
  contractors: {source: 'shovels'},
  // Funeral homes from Hunter's Discover (sources/hunter/). See docs/hunter.md.
  funeral_homes: {
    source: 'hunter',
    // Hunter company list of every domain this campaign has looked at, searched or skipped.
    // Discover leaves it out, so each run sees companies it hasn't seen. Found or made by name.
    companyList: 'JoJoSpring seen: funeral homes',
    // Discover filters. Alaska and Hawaii are excluded in code whatever this says
    // (discoverBody_ in sources/hunter/leads.js). "Consumer Services" was the cleanest of the
    // industries tested on 2026-11-30 (docs/hunter.md); Hunter has no death-care industry.
    discover: {
      // Including the US alone once let a French company through, so other continents are
      // excluded too.
      headquarters_location: {
        include: [{country: 'US'}],
        exclude: ['Europe', 'Asia', 'Africa', 'South America', 'Oceania', 'Antarctica']
          .map(continent => ({continent})),
      },
      industry: {include: ['Consumer Services']},
      headcount: ['1-10', '11-50', '51-200'],
      keywords: {include: ['funeral', 'mortuary'], match: 'any'},
    },
    // Organizations Discover returns that aren't funeral homes: trade groups, regulators and
    // schools. Cemetery associations and cremation societies are real operators, so plain
    // "association" and "society" stay allowed.
    skipNames: /\b(directors association|foundation|conference|examining|consumers?|institute|college|university|school)\b/i,
  },
};

/** The lead's (or template row's) campaign: its `campaign` value, or DEFAULT_CAMPAIGN when blank. */
function campaignOf(row) {
  return String((row && row.campaign) || '').trim() || DEFAULT_CAMPAIGN;
}

/** The lead source behind a campaign ('shovels', 'hunter'), or '' for a campaign not in CAMPAIGNS. */
function sourceOf(campaign) {
  return (CAMPAIGNS[campaign] || {}).source || '';
}

/** The CAMPAIGNS entries for one source, as [[name, config]]. */
function campaignsFor(source) {
  return Object.keys(CAMPAIGNS).filter(name => CAMPAIGNS[name].source === source)
    .map(name => [name, CAMPAIGNS[name]]);
}
