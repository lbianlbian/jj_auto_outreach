/**
 * Hunter records in the Drive archive: one JSON file per domain searched (paid), lead or not,
 * in the same folder as the Shovels records (archive.js in sources/shovels/), saved through
 * archiveRecords_ with this file maker.
 */

/** One record from fetchHunterLeads as a Drive file: {name, data}. */
function hunterRecordFile_(fetchedOn, record) {
  const domain = String(record.domain).replace(/[^A-Za-z0-9_.-]/g, '_');
  return {
    name: `${fetchedOn}_hunter_${record.campaign}_${domain}.json`,
    data: {
      fetched_on: fetchedOn,
      source: 'hunter',
      campaign: record.campaign,
      outcome: record.outcome,
      picked_email: record.picked,
      company: record.company,
      domain_search: record.domain_search,
    },
  };
}
