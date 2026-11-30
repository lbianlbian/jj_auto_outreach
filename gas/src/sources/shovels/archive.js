/**
 * The Drive archive: one JSON file per contractor bought from Shovels, leads and skipped
 * ones alike, so we can see what we paid for (e.g. why a run found no emails) without
 * buying the record again. setup() creates the folder; dailyRun() fills it after ingestion
 * through services.saveJson (see liveServices_ in main.js). A failed save never stops a run:
 * it's noted in the run_log row instead.
 */

const RECORDS_FOLDER_NAME = 'JoJoSpring Shovels records';
const RECORDS_FOLDER_ID_PROPERTY = 'RECORDS_FOLDER_ID';

/**
 * The records folder, created on the first run and found by the ID in Script Properties
 * after that, so renaming or moving it in Drive is fine. Returns {folder, created}.
 * Takes DriveApp and Script Properties as arguments so tests can pass fakes.
 */
function ensureRecordsFolder(driveApp, properties) {
  const id = properties.getProperty(RECORDS_FOLDER_ID_PROPERTY);
  if (id) {
    try {
      return {folder: driveApp.getFolderById(id), created: false};
    } catch (e) {
      // Don't quietly make a second folder: that would split the records in two.
      throw new Error(`Can't open the records folder ${id} (${e.message}). If it was deleted on purpose, ` +
                      `remove the ${RECORDS_FOLDER_ID_PROPERTY} script property and run setup again.`);
    }
  }
  const folder = driveApp.createFolder(RECORDS_FOLDER_NAME);
  properties.setProperty(RECORDS_FOLDER_ID_PROPERTY, folder.getId());
  return {folder, created: true};
}

/**
 * One record from fetchLeads as a Drive file: {name, data}. Names start with the day it was
 * bought, so sorting by name in Drive shows purchase order. The permit day is in the name
 * because one run can buy the same contractor on several days (each is billed).
 */
function recordFile_(fetchedOn, record) {
  const id = String(record.contractor.id).replace(/[^A-Za-z0-9_-]/g, '_');
  return {
    name: `${fetchedOn}_${record.state}_${record.search}_${record.permit_day}_${id}.json`,
    data: {
      fetched_on: fetchedOn,
      outcome: record.outcome,
      state: record.state,
      permit_day: record.permit_day,
      search: record.search,
      contractor: record.contractor,
    },
  };
}

/**
 * Save each record through saveJson(name, data). Stops at the first failure, since a Drive
 * error usually means every save would fail. Never throws. Returns {saved, error}, with
 * error the failure's message or ''. toFile turns a record into {name, data}: recordFile_
 * for Shovels records (the default), hunterRecordFile_ for Hunter ones.
 */
function archiveRecords_(saveJson, fetchedOn, records, toFile) {
  toFile = toFile || recordFile_;
  let saved = 0;
  try {
    records.forEach(record => {
      const file = toFile(fetchedOn, record);
      saveJson(file.name, file.data);
      saved++;
    });
  } catch (e) {
    console.warn(`Drive archive: saved ${saved} of ${records.length} records, then: ${e.message}`);
    return {saved, error: e.message};
  }
  console.log(`Drive archive: saved ${saved} records`);
  return {saved, error: ''};
}
