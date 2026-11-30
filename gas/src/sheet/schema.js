/**
 * The spreadsheet, declared in code. setupSheets() makes the real Sheet match this, and
 * store.js reads and writes columns by these header names, so moving or adding columns
 * by hand in the Sheet doesn't break anything. Mirrors docs/sheets.md; keep them in step.
 *
 * Changing a tab here and rerunning setup() adds missing tabs and columns. It never
 * deletes, renames or reorders anything, so renaming a column means doing it by hand.
 */

const SPREADSHEET_NAME = 'JoJoSpring outreach';
// Script Properties key holding the ID of the spreadsheet setupSheets() created.
const SPREADSHEET_ID_PROPERTY = 'SPREADSHEET_ID';

const SCHEMA = {
  // Leads, and the "don't contact again" list: ingestion skips any contractor_id or email
  // already here. Kept minimal on purpose; anything else can be looked up in Shovels by id.
  // zip_code is the contractor's address, to match a later order that never replied to the email.
  // email_success: blank until checked, "no" if the domain takes no mail or the email bounced,
  // "yes" if it was sent and no bounce has come back (see bounces.js).
  // campaign (campaigns.js) picks the template row; blank means "contractors". Hunter leads
  // have contractor_id = the company's domain and a blank zip_code.
  leads: {
    columns: ['campaign', 'contractor_id', 'emailed_at', 'name', 'thread_id', 'zip_code', 'email_success', 'email'],
  },
  // Days already searched per state, as inclusive date ranges. A state with no data gets
  // a row with blank start/end so searched_at still rotates it to the back.
  search_log: {
    columns: ['state', 'start', 'end', 'searched_at'],
  },
  // One row per dailyRun(), skipped runs included: the record of every credit spent.
  // ingested is "yes" when the credit guard let ingestion run; note says why not, or what failed.
  // One row per source (shovels, hunter) per run; credits are that source's. Blank source means shovels.
  run_log: {
    columns: ['source', 'ran_at', 'ingested', 'credits_used', 'credits_remaining', 'leads', 'emails_sent', 'note'],
  },
  // Companies and email domains never to pitch. The two columns are independent lists.
  blocklist: {
    columns: ['company', 'email_domain'],
    // Written only when the tab is first created; after that the tab is hand-edited.
    seed: {
      company: [
        'Tesla', 'SolarCity', 'Sunrun', 'Vivint Solar', 'SunPower', 'Sunnova', 'Freedom Forever',
        'Momentum Solar', 'Trinity Solar', 'Palmetto Solar', 'Blue Raven Solar', 'ADT Solar',
        'SunPro Solar', 'Titan Solar', 'Sunworks', 'Semper Solaris', 'Generac', 'Home Depot',
        "Lowe's", 'Rosendin', 'Cupertino Electric', 'Bergelectric', 'IES Commercial',
        'Integrated Electrical Services', 'MYR Group', 'Quanta Services', 'EMCOR',
        'Comfort Systems USA', 'Comcast', 'AT&T', 'Verizon', 'Charter Communications',
        'Pacific Gas and Electric', 'Southern California Edison', 'San Diego Gas & Electric',
        'Arizona Public Service', 'PCL Construction', 'Sundt Construction', 'Vector Security',
      ],
      email_domain: [
        'ipermitca.com', 'tesla.com', 'solarcity.com', 'sunrun.com', 'vivintsolar.com',
        'sunpower.com', 'sunnova.com', 'freedomforever.com', 'momentumsolar.com',
        'trinitysolar.com', 'homedepot.com', 'aps.com', 'pcl.com', 'sundt.com',
        'vectorsecurity.com', 'email.com', 'example.com', 'test.com', 'none.com',
        'noemail.com', 'jccal.org',
      ],
    },
  },
  // The pitch emails, hand-edited: a subject and body per row. Slots in {braces} are filled per
  // lead (see TEMPLATE_SLOTS in send.js); anything still in [square brackets] blocks sending.
  // One row per campaign (campaigns.js); a blank campaign means "contractors". The contractors
  // body is the user's docs/template.txt (2026-11-17); keep the two in step. Seeds are written
  // only when the tab is first created, so an existing Sheet's templates change by hand.
  // Hunter leads have no permit, state or city, so the funeral_homes row uses only {company}.
  template: {
    columns: ['campaign', 'subject', 'body'],
    seed: {
      campaign: ['contractors', 'funeral_homes'],
      subject: ['Light fixtures for your project in {state}', 'Lighting for {company}'],
      body: [[
        'Hi there,',
        '',
        "I'm Wesley, a student helping out with my dad's small online lighting store, JoJoSpring. " +
          'I saw you recently pulled {a_project_type} permit in {state}, so I wanted to reach out.',
        '',
        'We sell quality light fixtures at lower prices than Home Depot or Wayfair and offer free shipping. ' +
          'You can see everything at https://www.jojospring.com.',
        '',
        'Popular with contractors right now:',
        '1. Lynn Antique Glass Pendant Lights ' +
          '(https://jojospring.com/index.php?main_page=product_info&cPath=2_8&products_id=2131)',
        '2. Daniela 5-light Antique Black Metal and Natural Wood Glass Chandelier ' +
          '(https://jojospring.com/index.php?main_page=product_info&cPath=2_8&products_id=2394)',
        '3. Mariana Cognac Glass Cluster Pendant in Antique Black Finish ' +
          '(https://jojospring.com/index.php?main_page=product_info&cPath=2_8&products_id=2132)',
        '',
        "If you need several fixtures for a job, just reply to this email and we'll put together a " +
          'discounted bundle for you.',
        '',
        'Wishing you the best with the project, and we hope we can help!',
        '',
        'Wesley',
        '3018 Durfee Ave, Ste C',
        'El Monte, CA 91732',
        '',
        `P.S. If you don't want to hear from me, reply "no thanks" and I won't email again.`,
      ].join('\n'), [
        'Hi there,',
        '',
        "I'm Wesley, a student helping out with my dad's small online lighting store, JoJoSpring. " +
          'I came across {company} and wanted to reach out, since chapels, visitation rooms and ' +
          'lobbies are where the right lighting helps families feel welcome.',
        '',
        'We sell quality chandeliers, pendants and wall sconces at lower prices than Home Depot or ' +
          'Wayfair, with free shipping. You can see everything at https://www.jojospring.com.',
        '',
        "If you're updating a room or need several matching fixtures, just reply to this email and " +
          "we'll put together a discounted bundle for you.",
        '',
        'Thank you for the care you give families, and we hope we can help!',
        '',
        'Wesley',
        '3018 Durfee Ave, Ste C',
        'El Monte, CA 91732',
        '',
        `P.S. If you don't want to hear from me, reply "no thanks" and I won't email again.`,
      ].join('\n')],
    },
  },
  // One cell, A2: "yes" lets automatic outreach run, anything else stops it. Starts at "no"
  // so nothing runs on its own until it's turned on by hand. Sending checks it (outreachEnabled);
  // flipping it automatically on a reply is JJ-22.
  kill_switch: {
    columns: ['Continue automatic outreach?'],
    seed: {'Continue automatic outreach?': ['no']},
  },
};
