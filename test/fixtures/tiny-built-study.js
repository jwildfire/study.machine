/**
 * A tiny study in the shape study.builder gives an opened study. MADE UP BY HAND.
 *
 * Nothing here comes from a real study, site or person, and it is not
 * study.builder or gsm.datasim output: the sites, participants, dates and
 * every value were typed in by hand to exercise `adapter/studybuilder.js`.
 * Only the table ids and column names follow gsm.datasim's raw tables, and the
 * CSV follows how R writes them (text quoted, numbers and dates bare).
 *
 * Shape: 3 sites, 6 participants plus one row of a participant who is not in
 * `SUBJ`; the study runs from 2030-01-01 (day 0, the first site activation)
 * to the snapshot on 2030-03-31 (day 89). Two of three history snapshots are
 * usable (days 30 and 89).
 *
 * Participants, by outcome:
 *
 * - P01 completed (randomized from the first dose; a serious adverse event;
 *   a screening visit and its labs dated before day 0);
 * - P02 screen failure;
 * - P03 withdrew (a protocol deviation);
 * - P04 died (the completion row's reason says so; there is no Death table);
 * - P05 ongoing (a visit dated after the snapshot; a completion row with no answer);
 * - P06 still screening (no enrollment row and no decision).
 *
 * `tinyBuiltStudy({ dataManagement: true })` adds made-up `DATAENT`, `QUERY`
 * and `DATACHG` tables for P01.
 *
 * `tinyBuiltStudy({ reviews: true })` adds `at(date)`, as an opened study has it, giving a
 * made-up `reporting` / `Results` table for the two usable monthly reviews (days 30 and 89).
 * Hand count of each site's flag, the worst absolute `Flag` over its site rows, leaving out
 * the risk score (`Analysis_srs0001`, `srs0002`), country and unknown-site rows:
 *
 * - day 30: SITE01 amber (flags 0 and -1), SITE02 green (0, 0; its risk score is 2),
 *   SITE03 no flag (no rows);
 * - day 89: SITE01 red (-2 and 3, at most 2), SITE02 amber (1), SITE03 green (0; its risk score is 2).
 *
 * @module test/fixtures/tiny-built-study
 */

const csv = (lines) => lines.join('\n') + '\n';

const RAW = {
  STUDY: csv([
    '"studyid","nickname","num_plan_site","num_plan_subj","db_lock_dt"',
    '"TINY-01","MADE-UP",3,6,2030-05-01',
  ]),
  SITE: csv([
    '"studyid","invid","site_active_dt","City","Country"',
    // listed out of order on purpose: sites are ordered by activation
    '"TINY-01","SITE02",2030-01-03,"Southtown","Nowhere"',
    '"TINY-01","SITE01",2030-01-01,"Northtown","Nowhere"',
    '"TINY-01","SITE03",2030-01-20,"Easttown","Elsewhere"',
  ]),
  SUBJ: csv([
    '"studyid","mincreated_dts","invid","subjid","enrollyn","enrolldt","firstdosedate","arm"',
    '"TINY-01",2030-01-01,"SITE01","P01","Y",2030-01-10,2030-01-10,"Arm A"',
    '"TINY-01",2030-01-05,"SITE01","P02","N",,,""',
    '"TINY-01",2030-01-04,"SITE02","P03","Y",2030-01-12,2030-01-14,"Arm B"',
    '"TINY-01",2030-01-06,"SITE02","P04","Y",2030-01-15,2030-01-16,"Arm A"',
    '"TINY-01",2030-01-25,"SITE03","P05","Y",2030-02-01,,"Arm B"',
    '"TINY-01",2030-03-01,"SITE03","P06",,,,""',
  ]),
  ENROLL: csv([
    '"studyid","enroll_dt","subjid","invid","enrollyn","subjectid"',
    '"TINY-01",2030-01-09,"P01","SITE01","Y","XX-P01"',
    '"TINY-01",2030-01-08,"P02","SITE01","N","XX-P02"',
    '"TINY-01",2030-01-12,"P03","SITE02","Y","XX-P03"',
    '"TINY-01",2030-01-15,"P04","SITE02","Y","XX-P04"',
    '"TINY-01",2030-02-01,"P05","SITE03","Y","XX-P05"',
  ]),
  VISIT: csv([
    '"studyid","visit_dt","visit","instancename","subjid","invid"',
    '"TINY-01","2029-12-30","Screening","Screening","P01","SITE01"',
    '"TINY-01","2030-01-10","Baseline","Baseline","P01","SITE01"',
    '"TINY-01","2030-01-24","Week 2","Week 2","P01","SITE01"',
    '"TINY-01","2030-01-06","Screening","Screening","P02","SITE01"',
    '"TINY-01","2030-01-12","Baseline","Baseline","P03","SITE02"',
    '"TINY-01","2030-01-15","Baseline","Baseline","P04","SITE02"',
    '"TINY-01","2030-02-01","Baseline","Baseline","P05","SITE03"',
    '"TINY-01","2030-04-10","Week 8","Week 8","P05","SITE03"',
  ]),
  LB: csv([
    '"studyid","lb_dt","battrnam","lbtstnam","subjid","visnam","lbresn"',
    '"TINY-01",2029-12-30,"CHEMISTRY","Test A","P01","Screening",1.5',
    '"TINY-01",2029-12-30,"CHEMISTRY","Test B","P01","Screening",22',
    '"TINY-01",2030-01-10,"HEMATOLOGY","Test C","P01","Baseline",4',
    '"TINY-01",2030-01-10,"CHEMISTRY","Test A","P01","Baseline",1.7',
    '"TINY-01",2030-01-12,"CHEMISTRY","Test A","P03","Baseline",1.1',
  ]),
  VS: csv([
    '"studyid","vs_dt","sysbp","subjid","visit"',
    '"TINY-01",2030-01-10,120,"P01","Baseline"',
    '"TINY-01",2030-01-12,131,"P03","Baseline"',
  ]),
  AE: csv([
    '"studyid","subjid","aeser","mdrpt_nsv","aetoxgr","mincreated_dts","aest_dt"',
    '"TINY-01","P01","Y","Made-up term one",3,2030-01-31,2030-01-15',
    '"TINY-01","P04","N","Made-up term two",1,2030-02-28,2030-02-10',
    '"TINY-01","P99","N","Made-up term three",1,2030-02-28,2030-02-11',
  ]),
  PD: csv([
    '"studyid","subjid","deemedimportant","dvdecod","dvdtm"',
    '"TINY-01","P03","Yes","Made-up category",2030-01-20',
  ]),
  STUDCOMP: csv([
    '"studyid","compyn","compreas","mincreated_dts","subjid","invid"',
    '"TINY-01","Y","",2030-02-20,"P01","SITE01"',
    '"TINY-01","N","Withdrew Consent",2030-03-01,"P03","SITE02"',
    '"TINY-01","N","Death",2030-02-28,"P04","SITE02"',
    '"TINY-01",,"",2030-03-15,"P05","SITE03"',
  ]),
  SDRGCOMP: csv([
    '"studyid","subjid","sdrgyn","mincreated_dts"',
    '"TINY-01","P01","Y",2030-02-15',
  ]),
};

const DATA_MANAGEMENT = {
  DATAENT: csv([
    '"studyid","subjectname","visnam","form","visit_date","data_entry_lag"',
    '"TINY-01","P01-XXXX","Baseline","VS",2030-01-12,2',
  ]),
  QUERY: csv([
    '"studyid","subjectname","visnam","form","querystatus","created"',
    '"TINY-01","P01-XXXX","Baseline","VS","Closed",2030-01-14',
  ]),
  DATACHG: csv([
    '"studyid","subjectname","visnam","form","field","visit_date"',
    '"TINY-01","P01-XXXX","Baseline","VS","SYSBP",2030-01-12',
    '"TINY-01","P01-XXXX","Week 2","AE","AETERM",2030-01-24',
  ]),
};

const RESULTS_HEAD = '"GroupID","GroupLevel","Numerator","Denominator","Metric","Score","Flag","MetricID","SnapshotDate","StudyID"';
const result = (id, level, flag, metric, date) => `"${id}","${level}",1,10,0.1,0,${flag},"${metric}",${date},"TINY-01"`;

const RESULTS = {
  '2030-01-31': csv([
    RESULTS_HEAD,
    result('SITE01', 'Site', 0, 'Analysis_kri0001', '2030-01-31'),
    result('SITE01', 'Site', -1, 'Analysis_kri0002', '2030-01-31'),
    result('SITE02', 'Site', 0, 'Analysis_kri0001', '2030-01-31'),
    result('SITE02', 'Site', 0, 'Analysis_kri0002', '2030-01-31'),
    result('SITE02', 'Site', 2, 'Analysis_srs0001', '2030-01-31'),
    result('Nowhere', 'Country', 2, 'Analysis_kri0001', '2030-01-31'),
    result('SITE99', 'Site', 2, 'Analysis_kri0001', '2030-01-31'),
  ]),
  '2030-03-31': csv([
    RESULTS_HEAD,
    result('SITE01', 'Site', -2, 'Analysis_kri0001', '2030-03-31'),
    result('SITE01', 'Site', 3, 'Analysis_kri0002', '2030-03-31'),
    result('SITE02', 'Site', 1, 'Analysis_kri0001', '2030-03-31'),
    result('SITE03', 'Site', 0, 'Analysis_kri0001', '2030-03-31'),
    result('SITE03', 'Site', 2, 'srs0002', '2030-03-31'),
  ]),
};

/**
 * A fresh copy of the made-up opened study.
 *
 * @param {{dataManagement?: boolean, reviews?: boolean}} [options]
 * @returns {object}
 */
export function tinyBuiltStudy(options = {}) {
  const raw = { ...RAW, ...(options.dataManagement ? DATA_MANAGEMENT : {}) };
  const at = options.reviews
    ? (date) =>
        Object.hasOwn(RESULTS, date)
          ? { table: (layer, id) => (layer === 'reporting' && id === 'Results' ? { text: RESULTS[date] } : null) }
          : null
    : undefined;
  return {
    ...(at ? { at } : {}),
    id: 'TINY-01',
    args: { seed: 7 },
    snapshotDate: '2030-03-31',
    history: [
      { date: '2030-01-31', number: 1, problem: null },
      { date: '2030-02-28', number: 2, problem: 'made-up failure' },
      { date: '2030-03-31', number: 3, problem: null },
    ],
    layers: [
      { id: 'raw', tables: Object.entries(raw).map(([id, text]) => ({ id, text })) },
      // another layer, which the adapter does not read
      { id: 'adam', tables: [{ id: 'ADSL', text: '"USUBJID"\n"P01"\n' }] },
    ],
  };
}
