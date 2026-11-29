// The Drive archive of bought contractor records: the folder, the files, and how the daily
// run uses them. Fake Drive, fake Sheet, fake Shovels; offline.
const test = require('node:test');
const {loadGas, assert} = require('./gas');
const {FakeSpreadsheetApp, FakeProperties, FakeShovels} = require('./fakes');

class FakeDriveApp {
  constructor() { this.folders = {}; this.created = 0; }
  createFolder(name) {
    const id = `folder-${++this.created}`;
    const folder = {name, files: [], getId: () => id, getName: () => name, getUrl: () => `https://drive/${id}`};
    this.folders[id] = folder;
    return folder;
  }
  getFolderById(id) {
    if (!this.folders[id]) throw new Error('No item with the given ID could be found');
    return this.folders[id];
  }
}

const record = (id, outcome) => ({contractor: {id, primary_email: null, email: 'a@b.co, c@d.co'}, outcome,
                                  state: 'PA', permit_day: '2026-11-09', search: 'gc'});

test('setup makes the records folder once, then reuses it by ID', () => {
  const gas = loadGas();
  const drive = new FakeDriveApp();
  const properties = new FakeProperties();
  const first = gas.ensureRecordsFolder(drive, properties);
  assert.equal(first.created, true);
  assert.equal(first.folder.getName(), 'JoJoSpring Shovels records');
  assert.equal(properties.getProperty('RECORDS_FOLDER_ID'), first.folder.getId());
  const again = gas.ensureRecordsFolder(drive, properties);
  assert.equal(again.created, false);
  assert.equal(again.folder, first.folder);
  assert.equal(drive.created, 1);
});

test('a records folder that can\'t be opened is an error, not a second folder', () => {
  const gas = loadGas();
  const drive = new FakeDriveApp();
  assert.throws(() => gas.ensureRecordsFolder(drive, new FakeProperties({RECORDS_FOLDER_ID: 'gone'})),
                /Can't open the records folder gone/);
  assert.equal(drive.created, 0);
});

test('each record is one file named by purchase day, state, search, permit day and id, holding the raw record', () => {
  const gas = loadGas();
  const saved = [];
  const result = gas.archiveRecords_((name, data) => saved.push({name, data}), '2026-11-18',
                                     [record('C1', 'no primary email'), record('C/2', 'lead')]);
  assert.deepEqual(result, {saved: 2, error: ''});
  assert.deepEqual(saved.map(f => f.name), ['2026-11-18_PA_gc_2026-11-09_C1.json', '2026-11-18_PA_gc_2026-11-09_C_2.json']);
  assert.deepEqual(saved[0].data, {fetched_on: '2026-11-18', outcome: 'no primary email', state: 'PA',
                                   permit_day: '2026-11-09', search: 'gc',
                                   contractor: {id: 'C1', primary_email: null, email: 'a@b.co, c@d.co'}});
});

test('a failed save stops the archive and is reported, not thrown', () => {
  const gas = loadGas();
  let calls = 0;
  const result = gas.archiveRecords_(() => { if (++calls === 2) throw new Error('Drive quota'); }, '2026-11-18',
                                     [record('C1', 'lead'), record('C2', 'lead'), record('C3', 'lead')]);
  assert.deepEqual(result, {saved: 1, error: 'Drive quota'});
  assert.equal(calls, 2);
});

function dailyRun({archive, failAfterSearches = 0}) {
  const gas = loadGas();
  const ss = gas.setupSheets(new FakeSpreadsheetApp(), new FakeProperties()).spreadsheet;
  ss.getSheetByName('kill_switch').getRange(2, 1).setValues([['yes']]);
  const api = new FakeShovels();
  const realFetch = api.fetch;
  let searches = 0;
  const fetch = (url, headers) => (failAfterSearches && url.includes('/contractors/search') && ++searches > failAfterSearches
    ? {status: 400, headers: {}, body: 'boom'} : realFetch(url, headers));
  const archived = [];
  let error;
  try {
    gas.runDaily_(ss, new gas.ShovelsClient('test-key', fetch), {
      today: '2026-10-21', now: () => '2026-10-21 07:05', checkBounces: () => {}, send: () => 0,
      archive: records => { archived.push(...records); return archive(records); },
    });
  } catch (e) { error = e; }
  const [header, ...rows] = ss.getSheetByName('run_log').rows();
  const log = Object.fromEntries(header.map((h, i) => [h, rows[0][i]]));
  return {api, archived, log, error};
}

test('the daily run archives every contractor it paid for', () => {
  const {api, archived, log} = dailyRun({archive: records => ({saved: records.length, error: ''})});
  assert.ok(archived.length > 0);
  assert.equal(archived.length, api.billed);
  assert.equal(log.note, '');
});

test('a Drive failure doesn\'t stop the run; it goes in the run_log note', () => {
  const {archived, log, error} = dailyRun({archive: () => ({saved: 0, error: 'Drive is down'})});
  assert.equal(error, undefined);
  assert.ok(archived.length > 0);
  assert.equal(log.ingested, 'yes');
  assert.match(log.note, new RegExp(`Drive archive saved 0 of ${archived.length} records: Drive is down`));
});

test('an archive step that throws still doesn\'t stop the run', () => {
  const {log, error} = dailyRun({archive: () => { throw new Error('bug'); }});
  assert.equal(error, undefined);
  assert.match(log.note, /Drive archive failed: bug/);
});

test('a run that fails mid-ingestion still archives what it paid for', () => {
  const {api, archived, log, error} = dailyRun({archive: records => ({saved: records.length, error: ''}),
                                                failAfterSearches: 1});
  assert.ok(error, 'the run rethrows');
  assert.ok(archived.length > 0);
  assert.equal(archived.length, api.billed);
  assert.match(log.note, /error: HTTP 400/);
});
