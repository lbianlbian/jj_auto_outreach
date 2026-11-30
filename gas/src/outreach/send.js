/**
 * Fill the hand-edited template for each lead not emailed yet and send it. The mailer is
 * passed in (main.js wraps GmailApp) so tests can use a fake, and onSent is called after
 * each send so the lead is marked right away, not at the end of the run.
 */

// Most emails one run sends: today's new leads plus a backlog of unsent rows.
const MAX_EMAILS_PER_RUN = 20;

const STATE_NAMES = {
  AL: 'Alabama', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', DC: 'Washington, D.C.', FL: 'Florida', GA: 'Georgia',
  ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky',
  LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan',
  MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska',
  NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
  PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota',
  TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

// {slot} -> its text for a lead, with a fallback when the field is missing. Leads written
// by ingestion-only runs come from the Sheet and have no state, city or project type.
const TEMPLATE_SLOTS = {
  state: lead => STATE_NAMES[lead.state] || 'your area',  // the permit's state
  company: lead => lead.name || 'your company',
  city: lead => (lead.city ? titleCase_(lead.city) : 'your area'),  // the contractor's address
  project_type: lead => lead.project_type || 'electrical',
  // "pulled {a_project_type} permit": the most fixture-relevant job in the search window.
  a_project_type: lead => aProjectType_(lead),
};

// Permit tags in order of how strongly they suggest buying decorative fixtures, each with the
// phrase {a_project_type} writes. The article is spelled out because "an ADU" starts with a
// vowel sound but a consonant letter. Electricians always have the `electrical` tag.
const PROJECT_PHRASES = [
  ['kitchen', 'a kitchen remodel'],
  ['bathroom', 'a bathroom remodel'],
  ['adu', 'an ADU'],
  ['addition', 'an addition'],
  ['new_construction', 'a new construction'],
  ['remodel', 'a remodel'],
  ['electrical', 'an electrical'],
];
// Any other tag, or a lead from an earlier run with no Shovels record attached.
const PROJECT_PHRASE_FALLBACK = 'a building';

/**
 * The first PROJECT_PHRASES tag in the lead's tag_tally. On a contractor search, tag_tally
 * counts only the permits in the searched window (one day), so the phrase matches a permit
 * the contractor actually just pulled.
 */
function aProjectType_(lead) {
  const tally = (lead.contractor && lead.contractor.tag_tally) || {};
  const match = PROJECT_PHRASES.filter(([tag]) => Number(tally[tag]) > 0)[0];
  return match ? match[1] : PROJECT_PHRASE_FALLBACK;
}

/** Throw if the template still has [placeholders] to fill in or names a slot that doesn't exist. */
function checkTemplate(template) {
  const text = `${template.subject}\n${template.body}`;
  const unfilled = text.match(/\[[^\]\n]+\]/g);
  if (unfilled) {
    throw new Error(`Fill in ${[...new Set(unfilled)].join(', ')} in the template tab before sending.`);
  }
  const unknown = (text.match(/\{[^}\n]*\}/g) || []).filter(slot => !(slot.slice(1, -1) in TEMPLATE_SLOTS));
  if (unknown.length) {
    throw new Error(`Unknown slot ${unknown.join(', ')} in the template tab. ` +
                    `Slots: ${Object.keys(TEMPLATE_SLOTS).map(s => `{${s}}`).join(', ')}.`);
  }
}

/** The template's subject and body with every {slot} filled for this lead. */
function fillTemplate(template, lead) {
  const fill = text => text.replace(/\{(\w+)\}/g, (match, slot) =>
    (slot in TEMPLATE_SLOTS ? TEMPLATE_SLOTS[slot](lead) : match));
  return {subject: fill(template.subject), body: fill(template.body)};
}

/**
 * Leads-tab rows still to email (blank emailed_at), each merged with the same lead from
 * this run's fetchLeads when there is one, so the template gets its state, city and
 * project type. Rows from earlier runs go out with the slot fallbacks. Rows whose address
 * is known not to work (email_success "no") are never retried.
 */
function pendingLeads(rows, freshLeads) {
  const fresh = {};
  (freshLeads || []).forEach(lead => { fresh[lead.contractor_id] = lead; });
  return rows.filter(row => row.contractor_id && row.email && !row.emailed_at && row.email_success !== 'no')
    .map(row => Object.assign({}, fresh[row.contractor_id] || {}, row));
}

/**
 * Email each lead, up to maxEmails, with its campaign's template from templates
 * ({campaign: {subject, body}}, see loadTemplates), skipping any the blocklist now catches
 * (it may have been edited since the lead was found) and any whose campaign has no template
 * (they stay pending). mailer(to, subject, body) sends and returns the Gmail thread ID.
 * Optional mailServer(domain) is hasMailServer() bound to a fetch: a lead whose domain gets
 * false isn't sent and is passed to onUndeliverable.
 * Returns {sent: [{contractor_id, emailed_at, thread_id, campaign}], blocked: [ids],
 * undeliverable: [ids], noTemplate: [ids]}.
 */
function sendEmails(leads, templates, blocklist, mailer, options) {
  const {now, maxEmails, onSent, mailServer, onUndeliverable} = options;
  // Every template this run needs, checked before any send, so a bad template sends nothing.
  [...new Set(leads.filter(lead => !lead.emailed_at).map(campaignOf))]
    .filter(campaign => templates[campaign]).forEach(campaign => checkTemplate(templates[campaign]));
  const sent = [];
  const blocked = [];
  const undeliverable = [];
  const noTemplate = [];
  const servers = {};  // domain -> mailServer's answer, so each domain is looked up once a run
  for (const lead of leads) {
    if (lead.emailed_at) continue;
    if (sent.length >= maxEmails) break;
    const campaign = campaignOf(lead);
    if (!templates[campaign]) {
      noTemplate.push(lead.contractor_id);
      continue;
    }
    if (blockedLead_(lead, blocklist)) {
      blocked.push(lead.contractor_id);
      continue;
    }
    if (mailServer) {
      const domain = emailDomain_(lead.email);
      if (!(domain in servers)) servers[domain] = mailServer(domain);
      if (servers[domain] === false) {
        undeliverable.push(lead.contractor_id);
        if (onUndeliverable) onUndeliverable(lead.contractor_id);
        continue;
      }
    }
    const email = fillTemplate(templates[campaign], lead);
    const record = {contractor_id: lead.contractor_id, emailed_at: now(),
                    thread_id: mailer(lead.email, email.subject, email.body), campaign};
    if (onSent) onSent(record);
    sent.push(record);
  }
  return {sent, blocked, undeliverable, noTemplate};
}

/**
 * Email pending leads, marking each row as soon as its email goes out. freshLeads fill the
 * slots. Returns the sent records ({contractor_id, campaign, ...}). services: see liveServices_ in main.js.
 */
function sendPending_(services, freshLeads) {
  const spreadsheet = services.spreadsheet;
  if (!outreachEnabled(spreadsheet)) {
    console.log('kill switch is not "yes": no emails sent');
    return [];
  }
  checkBounces_(services);  // catches the last run's bounces
  const result = sendEmails(pendingLeads(loadLeads(spreadsheet), freshLeads), loadTemplates(spreadsheet),
                            loadBlocklist(spreadsheet), services.sendMail, {
    now: services.now,
    maxEmails: MAX_EMAILS_PER_RUN,
    onSent: sent => markEmailed(spreadsheet, sent.contractor_id, sent.emailed_at, sent.thread_id),
    mailServer: domain => hasMailServer(services.fetch, domain),
    onUndeliverable: id => updateLead(spreadsheet, id, {email_success: 'no'}),
  });
  console.log(`sent ${result.sent.length} emails` +
              (result.blocked.length ? `; blocklisted, not sent: ${result.blocked.join(', ')}` : '') +
              (result.undeliverable.length ? `; no mail server, not sent: ${result.undeliverable.join(', ')}` : '') +
              (result.noTemplate.length ? `; no template row for their campaign, not sent: ${result.noTemplate.join(', ')}` : ''));
  return result.sent;
}

function blockedLead_(lead, blocklist) {
  return blocklist.blocksCompany({business_name: lead.name}) || blocklist.emailDomains.has(emailDomain_(lead.email));
}

function emailDomain_(email) {
  return String(email).split('@').pop().trim().toLowerCase();
}

/** "SAN LUIS OBISPO" -> "San Luis Obispo". Shovels addresses are often all caps. */
function titleCase_(text) {
  return String(text).toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
}
