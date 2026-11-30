/**
 * The daily run: kill switch, bounce check, credit guard, ingestion, sending, run log, in
 * that order. Shovels comes in as a client and Gmail work as callbacks, so tests can run
 * the whole thing with fakes. main.js wires in the real services and the trigger.
 */

// Hard cap on contractors (= credits) one run may fetch, and the balance /usage must show
// before a run may spend. The cap never exceeds the floor, so a run can't overdraw.
// Set by the user on 2026-10-28; change them only with the user's say-so.
const RUN_CREDIT_CAP = 20;
const MIN_CREDITS_TO_RUN = 20;

// Hunter Domain Searches (= credits) one run may make, across every Hunter campaign.
// Set by the user on 2026-11-30 (4 a weekday, to use up the free plan's credits while testing).
// A run with fewer credits left searches only what's left.
const HUNTER_SEARCHES_PER_RUN = 4;

// dailyRun() fires between this hour and the next, script time zone, Monday to Friday.
const DAILY_RUN_HOUR = 7;
const DAILY_RUN_DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'];
const DAILY_RUN_HANDLER = 'dailyRun';

/**
 * One daily run with the given services (see liveServices_ in main.js; dryRun() passes
 * fakes). Returns the run_log rows it wrote: Shovels first, then Hunter.
 */
function dailyRunWith_(services) {
  if (!services.shovelsApiKey) throw new Error('Set the SHOVELS_API_KEY script property first.');
  const client = new ShovelsClient(services.shovelsApiKey, services.fetch, services.sleep);
  const today = services.today();
  const hunter = services.hunterApiKey ? new HunterClient(services.hunterApiKey, services.fetch, services.sleep) : null;
  return runDaily_(services.spreadsheet, client, {
    today: today,
    now: services.now,
    checkBounces: () => checkBounces_(services),
    send: leads => sendPending_(services, leads),
    archive: records => archiveRecords_(services.saveJson, today, records),
    hunter: hunter && ((log, archive) => ingestHunter_(services.spreadsheet, hunter, log, archive)),
    hunterArchive: records => archiveRecords_(services.saveJson, today, records, hunterRecordFile_),
  });
}

/**
 * One run. steps: {today, now(), checkBounces(), send(freshLeads) -> [{contractor_id, campaign}]
 * sent, optionally archive(records) -> {saved, error}, which gets every contractor ingestion
 * paid for, and optionally hunter(log, archive) -> fresh Hunter leads, which fills in log (its
 * run_log row) and passes what it paid for to archive, which wraps hunterArchive(records)}.
 * Writes one run_log row per source whatever happens, including when the kill switch stops
 * it, and returns them. A Hunter failure is noted and doesn't stop the Shovels leads from
 * being sent; any error is logged in its row's note and then rethrown.
 */
function runDaily_(spreadsheet, client, steps) {
  const row = source => ({ran_at: steps.now(), source, ingested: 'no', credits_used: 0, credits_remaining: '',
                          leads: 0, emails_sent: 0, note: ''});
  const log = row('shovels');
  const hunterLog = steps.hunter ? row('hunter') : null;
  const logs = [log, hunterLog].filter(Boolean);
  const leadsBefore = leadsBySource_(spreadsheet);
  const addNote = (target, note) => { target.note = [target.note, note].filter(Boolean).join('; '); };
  // The archive is for visibility only, so its failures are noted and never stop the run.
  const archiveWith = (target, save) => records => {
    if (!save || !records.length) return;
    try {
      const result = save(records);
      if (result && result.error) {
        addNote(target, `Drive archive saved ${result.saved} of ${records.length} records: ${result.error}`);
      }
    } catch (e) {
      addNote(target, `Drive archive failed: ${e.message}`);
    }
  };
  let hunterError = null;
  try {
    if (!outreachEnabled(spreadsheet)) {
      logs.forEach(target => { target.note = 'kill switch is not "yes": nothing done'; });
      return logs;
    }
    steps.checkBounces();
    const guard = creditGuard_(client);
    log.credits_remaining = guard.remaining;
    let leads = [];
    if (guard.ok) {
      log.ingested = 'yes';
      leads = ingest_(spreadsheet, client, steps.today, US_STATES, archiveWith(log, steps.archive)) || [];
    } else {
      addNote(log, guard.note);
    }
    if (hunterLog) {
      try {
        leads = leads.concat(steps.hunter(hunterLog, archiveWith(hunterLog, steps.hunterArchive)) || []);
      } catch (e) {
        addNote(hunterLog, `error: ${e.message}`);
        hunterError = e;
      }
    }
    const sent = steps.send(leads) || [];
    logs.forEach(target => {
      target.emails_sent = sent.filter(s => sourceOf(campaignOf(s)) === target.source).length;
    });
    if (hunterError) throw hunterError;
    return logs;
  } catch (e) {
    if (e !== hunterError) addNote(log, `error: ${e.message}`);
    throw e;
  } finally {
    log.credits_used = client.creditsUsed;
    if (client.creditsRemaining !== null) log.credits_remaining = client.creditsRemaining;
    const leadsAfter = leadsBySource_(spreadsheet);
    logs.forEach(target => {
      target.leads = (leadsAfter[target.source] || 0) - (leadsBefore[target.source] || 0);
      appendRunLog(spreadsheet, target);
    });
  }
}

/** {source: number of leads-tab rows} for the run_log's per-source lead counts. */
function leadsBySource_(spreadsheet) {
  const counts = {};
  loadLeads(spreadsheet).forEach(lead => {
    const source = sourceOf(campaignOf(lead));
    counts[source] = (counts[source] || 0) + 1;
  });
  return counts;
}

/**
 * Whether ingestion may spend, from the free /usage endpoint: {ok, remaining, note}.
 * Fails closed: if the balance can't be read, ingestion is skipped.
 */
function creditGuard_(client) {
  let usage;
  try {
    usage = client.usage();
  } catch (e) {
    return {ok: false, remaining: '', note: `credit check failed, ingestion skipped: ${e.message}`};
  }
  if (usage.overLimit || usage.remaining < MIN_CREDITS_TO_RUN) {
    return {ok: false, remaining: usage.remaining,
            note: `${usage.remaining} credits left, under ${MIN_CREDITS_TO_RUN}: ingestion skipped`};
  }
  return {ok: true, remaining: usage.remaining, note: ''};
}

/**
 * Fetch new leads into the leads tab and return them, or return null without a single
 * Shovels call when the kill switch isn't "yes". Spends at most RUN_CREDIT_CAP credits.
 * archive(records), if given, gets every contractor paid for, even when the run fails.
 */
function ingest_(spreadsheet, client, today, states = US_STATES, archive = null) {
  if (!outreachEnabled(spreadsheet)) {
    console.log('kill switch is not "yes": no Shovels calls');
    return null;
  }
  const searchLog = loadSearchLog(spreadsheet);
  let leads = [];
  let records = [];
  try {
    const result = fetchLeads(client, states, {
      today: today,
      blocklist: loadBlocklist(spreadsheet),
      knownLeads: loadLeads(spreadsheet),
      searchLog: searchLog,
      // Electricians and GCs in any mix; searchesForDay() alternates which goes first.
      targetLeads: 10,
      maxContractors: RUN_CREDIT_CAP,
    });
    leads = result.leads;
    records = result.records;
  } catch (e) {
    // Keep the leads found before the failure: they're already paid for.
    leads = (e.partial && e.partial.leads) || [];
    records = (e.partial && e.partial.records) || [];
    throw e;
  } finally {
    // Save even on failure so days and leads already paid for aren't fetched again.
    appendLeads(spreadsheet, leads);
    saveSearchLog(spreadsheet, searchLog);
    if (archive) archive(records);
    console.log(`wrote ${leads.length} leads; credits used: ${client.creditsUsed}, ` +
                `remaining: ${client.creditsRemaining}`);
  }
  return leads;
}

/**
 * The Hunter step: checks the free /account balance, then runs each Hunter campaign within
 * HUNTER_SEARCHES_PER_RUN, writes the leads and archives what was paid for. Fills in log (the
 * hunter run_log row) and returns the new leads. Throws on a failure, after saving what was paid for.
 */
function ingestHunter_(spreadsheet, client, log, archive) {
  let usage;
  try {
    usage = client.account();
  } catch (e) {
    log.note = `Hunter credit check failed, skipped: ${e.message}`;
    return [];
  }
  const update = () => {
    log.credits_used = client.creditsUsed;
    log.credits_remaining = usage.remaining - client.creditsUsed;
  };
  update();
  let budget = Math.min(HUNTER_SEARCHES_PER_RUN, Math.floor(usage.remaining));
  if (budget < 1) {
    log.note = `no Hunter credits left (resets ${usage.resetDate}): skipped`;
    return [];
  }
  log.ingested = 'yes';
  let leads = [];
  let records = [];
  try {
    for (const [name, campaign] of campaignsFor('hunter')) {
      const result = fetchHunterLeads(client, name, campaign, {
        blocklist: loadBlocklist(spreadsheet),
        knownLeads: loadLeads(spreadsheet).concat(leads),
        maxSearches: budget,
      });
      budget -= result.searches;
      leads = leads.concat(result.leads);
      records = records.concat(result.records);
    }
  } catch (e) {
    leads = leads.concat((e.partial && e.partial.leads) || []);
    records = records.concat((e.partial && e.partial.records) || []);
    throw e;
  } finally {
    appendLeads(spreadsheet, leads);
    if (archive) archive(records);
    update();
  }
  return leads;
}

/** Replace the dailyRun triggers with one per weekday. Returns {removed, created}. */
function installTriggers_(scriptApp) {
  const removed = removeTriggers_(scriptApp);
  DAILY_RUN_DAYS.forEach(day => {
    scriptApp.newTrigger(DAILY_RUN_HANDLER).timeBased()
      .onWeekDay(scriptApp.WeekDay[day]).atHour(DAILY_RUN_HOUR).create();
  });
  return {removed, created: DAILY_RUN_DAYS.length};
}

/** Delete this project's dailyRun triggers, leaving any others. Returns how many. */
function removeTriggers_(scriptApp) {
  const ours = scriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === DAILY_RUN_HANDLER);
  ours.forEach(trigger => scriptApp.deleteTrigger(trigger));
  return ours.length;
}
