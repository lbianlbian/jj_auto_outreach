/**
 * Thin client for the Hunter v2 API, tracking credits spent. See docs/hunter.md.
 *
 * Only Domain Search costs anything: 1 credit per search that returns at least one email,
 * reported in the X-Credits-Used header. Account, Discover, Companies and Company Lists are free.
 * HTTP goes through the injected fetch(url, headers, request) -> {status, headers, body},
 * with request = {method, body} for anything but a GET, so tests can pass a fake API.
 * The key goes in a header, never the URL, so it can't end up in a log line.
 */

const HUNTER_BASE_URL = 'https://api.hunter.io/v2';
const HUNTER_MAX_RETRIES = 4;
// Emails one Domain Search returns. The free plan allows at most 10.
const HUNTER_EMAILS_PER_SEARCH = 10;

class HunterClient {
  constructor(apiKey, fetch, sleep) {
    this.apiKey = apiKey;
    this.fetch = fetch;
    this.sleep = sleep || (() => {});
    this.creditsUsed = 0;
  }

  /** One call with retry on Hunter's rate limit (403) and 5xx. Returns {data, meta, headers}. */
  request_(method, path, params, body) {
    const query = toQuery_(params || {});
    const url = `${HUNTER_BASE_URL}${path}${query ? `?${query}` : ''}`;
    const headers = {'X-API-KEY': this.apiKey, 'Accept': 'application/json'};
    const request = method === 'GET' ? undefined : {method, body: JSON.stringify(body || {})};
    for (let attempt = 0; attempt < HUNTER_MAX_RETRIES; attempt++) {
      const resp = this.fetch(url, headers, request);
      // Hunter answers 403 for its rate limit and 429 for an exhausted plan, which waiting won't fix.
      const rateLimited = resp.status === 403 && /rate limit/i.test(String(resp.body));
      if (rateLimited || resp.status >= 500) {
        const wait = 2 ** attempt;
        console.warn(`Hunter HTTP ${resp.status} on ${path}, retrying in ${wait}s`);
        this.sleep(wait * 1000);
        continue;
      }
      if (resp.status >= 400) throw new Error(`Hunter HTTP ${resp.status} on ${path}: ${String(resp.body).slice(0, 300)}`);
      const json = resp.body ? JSON.parse(resp.body) : {};
      return {data: json.data, meta: json.meta || {}, headers: resp.headers || {}};
    }
    throw new Error(`Hunter ${path} still failing after ${HUNTER_MAX_RETRIES} tries`);
  }

  /** Credits left this billing period, from the free /account endpoint: {remaining, resetDate, plan}. */
  account() {
    const data = this.request_('GET', '/account').data || {};
    const requests = data.requests || {};
    // A team with one credit pool reports it under `credits`; older plans count searches.
    const pool = requests.credits || requests.searches || {};
    const remaining = Number(pool.remaining);
    if (!Number.isFinite(remaining)) throw new Error('Hunter /account returned no remaining credits');
    return {remaining, resetDate: data.reset_date || '', plan: data.plan_name || ''};
  }

  /** Free: up to 100 companies matching the filters, as [{domain, organization, emails_count}]. */
  discover(filters) {
    return this.request_('POST', '/discover', {}, filters).data || [];
  }

  /**
   * PAID: the emails Hunter knows at a domain, as its `data` ({domain, organization, emails: [...]}).
   * Costs 1 credit when any email comes back; a repeat of the same search this period is free.
   */
  domainSearch(domain) {
    const resp = this.request_('GET', '/domain-search', {domain, limit: HUNTER_EMAILS_PER_SEARCH});
    const data = resp.data || {};
    const header = resp.headers['x-credits-used'];
    // The header is documented; if it's ever missing, count a search with results as 1 credit.
    this.creditsUsed += header !== undefined ? Number(header) : ((data.emails || []).length ? 1 : 0);
    return data;
  }

  /** Free: the id of the static company list with this name, made if there isn't one. */
  companyListId(name) {
    const lists = (this.request_('GET', '/company-lists', {limit: 1000}).data || {}).company_lists || [];
    const found = lists.filter(list => list.name === name && list.type === 'static')[0];
    if (found) return found.id;
    return this.request_('POST', '/company-lists', {}, {name}).data.id;
  }

  /** Free: save the domain as a team company and add it to the list. Adding it twice is harmless. */
  addToCompanyList(listId, domain) {
    const company = this.request_('POST', '/companies', {}, {domain}).data;
    this.request_('POST', `/company-lists/${listId}/companies`, {}, {company_id: company.id});
  }
}
