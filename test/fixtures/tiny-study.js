/**
 * A tiny study for the tests. MADE UP BY HAND.
 *
 * Nothing here comes from a real study, site or person. The sites, the
 * participants, their dates and every value in every row were typed in by
 * hand to exercise the code. It is not a generator and not datasim output;
 * the table and column names only follow datasim's naming style.
 *
 * Shape: 3 sites, 8 participants, 68 events with parent links, 55 rows in six
 * tables (SITE, SUBJ, ENROLL, VISIT, LB, Raw_AE), 2 snapshots.
 *
 * Participants, by outcome:
 *
 * - P001 completed, P005 completed, P008 completed;
 * - P002 screen failure;
 * - P003 withdrew;
 * - P004 died;
 * - P006 and P007 still on study on the last day (ongoing).
 *
 * @module test/fixtures/tiny-study
 */

/** Event tuples: id, parent, type, workflow, day, participant, site. */
const EVENT_TUPLES = [
  // the study and its sites
  ['E001', null, 'study', 'study', 0, null, null],
  ['E002', 'E001', 'site', 'site', 0, null, 'S01'],
  ['E003', 'E001', 'site', 'site', 5, null, 'S02'],
  ['E004', 'E001', 'site', 'site', 12, null, 'S03'],

  // P001, Site Alpha: completed
  ['E101', 'E002', 'participant', 'participant_record', 10, 'P001', 'S01'],
  ['E102', 'E101', 'screening', 'screening', 10, 'P001', 'S01'],
  ['E103', 'E101', 'enrollment', 'enrollment', 14, 'P001', 'S01'],
  ['E104', 'E101', 'visit', 'visit', 14, 'P001', 'S01'],
  ['E105', 'E104', 'lab_panel', 'lab_panel', 14, 'P001', 'S01'],
  ['E106', 'E101', 'adverse_event', 'adverse_event', 30, 'P001', 'S01'],
  ['E107', 'E101', 'visit', 'visit', 42, 'P001', 'S01'],
  ['E108', 'E107', 'lab_panel', 'lab_panel', 42, 'P001', 'S01'],
  ['E109', 'E107', 'data_query', 'data_query', 50, 'P001', 'S01'],
  ['E110', 'E101', 'visit', 'visit', 90, 'P001', 'S01'],
  ['E111', 'E110', 'treatment_end', 'treatment_end', 90, 'P001', 'S01'],
  ['E112', 'E101', 'study_end', 'study_end', 90, 'P001', 'S01'],

  // P002, Site Alpha: screen failure
  ['E201', 'E002', 'participant', 'participant_record', 12, 'P002', 'S01'],
  ['E202', 'E201', 'screening', 'screening', 12, 'P002', 'S01'],
  ['E203', 'E201', 'enrollment', 'enrollment', 16, 'P002', 'S01'],

  // P003, Site Bravo: withdrew
  ['E301', 'E003', 'participant', 'participant_record', 15, 'P003', 'S02'],
  ['E302', 'E301', 'screening', 'screening', 15, 'P003', 'S02'],
  ['E303', 'E301', 'enrollment', 'enrollment', 19, 'P003', 'S02'],
  ['E304', 'E301', 'visit', 'visit', 20, 'P003', 'S02'],
  ['E305', 'E304', 'lab_panel', 'lab_panel', 20, 'P003', 'S02'],
  ['E306', 'E301', 'adverse_event', 'adverse_event', 35, 'P003', 'S02'],
  ['E307', 'E301', 'treatment_end', 'treatment_end', 55, 'P003', 'S02'],
  ['E308', 'E301', 'study_end', 'study_end', 55, 'P003', 'S02'],

  // P004, Site Bravo: died
  ['E401', 'E003', 'participant', 'participant_record', 20, 'P004', 'S02'],
  ['E402', 'E401', 'screening', 'screening', 20, 'P004', 'S02'],
  ['E403', 'E401', 'enrollment', 'enrollment', 24, 'P004', 'S02'],
  ['E404', 'E401', 'visit', 'visit', 24, 'P004', 'S02'],
  ['E405', 'E404', 'lab_panel', 'lab_panel', 24, 'P004', 'S02'],
  ['E406', 'E401', 'adverse_event', 'adverse_event', 40, 'P004', 'S02'],
  ['E407', 'E401', 'visit', 'visit', 52, 'P004', 'S02'],
  ['E408', 'E401', 'treatment_end', 'treatment_end', 70, 'P004', 'S02'],
  ['E409', 'E401', 'study_end', 'study_end', 70, 'P004', 'S02'],
  ['E410', 'E409', 'death', 'death', 70, 'P004', 'S02'],

  // P005, Site Charlie: completed
  ['E501', 'E004', 'participant', 'participant_record', 25, 'P005', 'S03'],
  ['E502', 'E501', 'screening', 'screening', 25, 'P005', 'S03'],
  ['E503', 'E501', 'enrollment', 'enrollment', 28, 'P005', 'S03'],
  ['E504', 'E501', 'visit', 'visit', 28, 'P005', 'S03'],
  ['E505', 'E504', 'lab_panel', 'lab_panel', 28, 'P005', 'S03'],
  ['E506', 'E501', 'visit', 'visit', 56, 'P005', 'S03'],
  ['E507', 'E501', 'visit', 'visit', 100, 'P005', 'S03'],
  ['E508', 'E507', 'treatment_end', 'treatment_end', 100, 'P005', 'S03'],
  ['E509', 'E501', 'study_end', 'study_end', 100, 'P005', 'S03'],

  // P006, Site Charlie: ongoing
  ['E601', 'E004', 'participant', 'participant_record', 30, 'P006', 'S03'],
  ['E602', 'E601', 'screening', 'screening', 30, 'P006', 'S03'],
  ['E603', 'E601', 'enrollment', 'enrollment', 33, 'P006', 'S03'],
  ['E604', 'E601', 'visit', 'visit', 33, 'P006', 'S03'],
  ['E605', 'E604', 'lab_panel', 'lab_panel', 33, 'P006', 'S03'],
  ['E606', 'E601', 'adverse_event', 'adverse_event', 60, 'P006', 'S03'],
  ['E607', 'E601', 'visit', 'visit', 61, 'P006', 'S03'],

  // P007, Site Alpha: ongoing (enrolled a day before randomization)
  ['E701', 'E002', 'participant', 'participant_record', 40, 'P007', 'S01'],
  ['E702', 'E701', 'screening', 'screening', 40, 'P007', 'S01'],
  ['E703', 'E701', 'enrollment', 'enrollment', 44, 'P007', 'S01'],
  ['E704', 'E701', 'visit', 'visit', 45, 'P007', 'S01'],
  ['E705', 'E704', 'lab_panel', 'lab_panel', 45, 'P007', 'S01'],
  ['E706', 'E701', 'visit', 'visit', 73, 'P007', 'S01'],

  // P008, Site Bravo: completed
  ['E801', 'E003', 'participant', 'participant_record', 50, 'P008', 'S02'],
  ['E802', 'E801', 'screening', 'screening', 50, 'P008', 'S02'],
  ['E803', 'E801', 'enrollment', 'enrollment', 53, 'P008', 'S02'],
  ['E804', 'E801', 'visit', 'visit', 53, 'P008', 'S02'],
  ['E805', 'E801', 'visit', 'visit', 81, 'P008', 'S02'],
  ['E806', 'E801', 'adverse_event', 'adverse_event', 85, 'P008', 'S02'],
  ['E807', 'E801', 'visit', 'visit', 105, 'P008', 'S02'],
  ['E808', 'E807', 'treatment_end', 'treatment_end', 105, 'P008', 'S02'],
  ['E809', 'E801', 'study_end', 'study_end', 105, 'P008', 'S02'],
];

const STUDY_ID = 'TINY-01';

/**
 * Build a fresh copy of the tiny study. Each call returns new objects, so a
 * test may change its copy without affecting others.
 *
 * @returns {object} A study object (v0).
 */
export function tinyStudy() {
  return {
    meta: {
      title: 'Tiny made-up study',
      seed: 7,
      startDate: '2027-01-04',
      endDay: 120,
      source: 'hand-written test fixture; all values made up',
    },
    sites: [
      { id: 'S01', name: 'Site Alpha', country: 'US', openDay: 0, closeDay: null },
      { id: 'S02', name: 'Site Bravo', country: 'CA', openDay: 5, closeDay: 110 },
      { id: 'S03', name: 'Site Charlie', country: 'DE', openDay: 12, closeDay: null },
    ],
    participants: [
      { id: 'P001', site: 'S01', screenDay: 10, enrollDay: 14, randDay: 14, arm: 'A', endDay: 90, outcome: 'completed' },
      { id: 'P002', site: 'S01', screenDay: 12, enrollDay: null, randDay: null, arm: null, endDay: 16, outcome: 'screen-failed' },
      { id: 'P003', site: 'S02', screenDay: 15, enrollDay: 19, randDay: 20, arm: 'B', endDay: 55, outcome: 'withdrew' },
      { id: 'P004', site: 'S02', screenDay: 20, enrollDay: 24, randDay: 24, arm: 'A', endDay: 70, outcome: 'died' },
      { id: 'P005', site: 'S03', screenDay: 25, enrollDay: 28, randDay: 28, arm: 'B', endDay: 100, outcome: 'completed' },
      { id: 'P006', site: 'S03', screenDay: 30, enrollDay: 33, randDay: 33, arm: 'A', endDay: null, outcome: 'ongoing' },
      { id: 'P007', site: 'S01', screenDay: 40, enrollDay: 44, randDay: 45, arm: 'B', endDay: null, outcome: 'ongoing' },
      { id: 'P008', site: 'S02', screenDay: 50, enrollDay: 53, randDay: 53, arm: 'A', endDay: 105, outcome: 'completed' },
    ],
    events: EVENT_TUPLES.map(([id, parent, type, workflow, day, participant, site]) => ({
      id,
      parent,
      type,
      workflow,
      day,
      participant,
      site,
    })),
    tables: {
      SITE: {
        columns: ['event_id', 'studyid', 'siteid', 'site_name', 'country', 'site_active_dt'],
        eventIdColumn: 'event_id',
        rows: [
          ['E002', STUDY_ID, 'S01', 'Site Alpha', 'US', '2027-01-04'],
          ['E003', STUDY_ID, 'S02', 'Site Bravo', 'CA', '2027-01-09'],
          ['E004', STUDY_ID, 'S03', 'Site Charlie', 'DE', '2027-01-16'],
        ],
      },
      SUBJ: {
        columns: ['event_id', 'studyid', 'siteid', 'subjid', 'country', 'scrn_dt'],
        eventIdColumn: 'event_id',
        rows: [
          ['E101', STUDY_ID, 'S01', 'P001', 'US', '2027-01-14'],
          ['E201', STUDY_ID, 'S01', 'P002', 'US', '2027-01-16'],
          ['E301', STUDY_ID, 'S02', 'P003', 'CA', '2027-01-19'],
          ['E401', STUDY_ID, 'S02', 'P004', 'CA', '2027-01-24'],
          ['E501', STUDY_ID, 'S03', 'P005', 'DE', '2027-01-29'],
          ['E601', STUDY_ID, 'S03', 'P006', 'DE', '2027-02-03'],
          ['E701', STUDY_ID, 'S01', 'P007', 'US', '2027-02-13'],
          ['E801', STUDY_ID, 'S02', 'P008', 'CA', '2027-02-23'],
        ],
      },
      ENROLL: {
        columns: ['event_id', 'studyid', 'siteid', 'subjid', 'enrollyn', 'enroll_dt', 'sfreas'],
        eventIdColumn: 'event_id',
        rows: [
          ['E103', STUDY_ID, 'S01', 'P001', 'Y', '2027-01-18', null],
          ['E203', STUDY_ID, 'S01', 'P002', 'N', '2027-01-20', 'Inclusion criterion not met'],
          ['E303', STUDY_ID, 'S02', 'P003', 'Y', '2027-01-23', null],
          ['E403', STUDY_ID, 'S02', 'P004', 'Y', '2027-01-28', null],
          ['E503', STUDY_ID, 'S03', 'P005', 'Y', '2027-02-01', null],
          ['E603', STUDY_ID, 'S03', 'P006', 'Y', '2027-02-06', null],
          ['E703', STUDY_ID, 'S01', 'P007', 'Y', '2027-02-17', null],
          ['E803', STUDY_ID, 'S02', 'P008', 'Y', '2027-02-26', null],
        ],
      },
      VISIT: {
        columns: ['event_id', 'studyid', 'siteid', 'subjid', 'foldername', 'visit_dt'],
        eventIdColumn: 'event_id',
        rows: [
          ['E104', STUDY_ID, 'S01', 'P001', 'VISIT 1', '2027-01-18'],
          ['E107', STUDY_ID, 'S01', 'P001', 'VISIT 2', '2027-02-15'],
          ['E110', STUDY_ID, 'S01', 'P001', 'End of Treatment', '2027-04-04'],
          ['E304', STUDY_ID, 'S02', 'P003', 'VISIT 1', '2027-01-24'],
          ['E404', STUDY_ID, 'S02', 'P004', 'VISIT 1', '2027-01-28'],
          ['E407', STUDY_ID, 'S02', 'P004', 'VISIT 2', '2027-02-25'],
          ['E504', STUDY_ID, 'S03', 'P005', 'VISIT 1', '2027-02-01'],
          ['E506', STUDY_ID, 'S03', 'P005', 'VISIT 2', '2027-03-01'],
          ['E507', STUDY_ID, 'S03', 'P005', 'End of Treatment', '2027-04-14'],
          ['E604', STUDY_ID, 'S03', 'P006', 'VISIT 1', '2027-02-06'],
          ['E607', STUDY_ID, 'S03', 'P006', 'VISIT 2', '2027-03-06'],
          ['E704', STUDY_ID, 'S01', 'P007', 'VISIT 1', '2027-02-18'],
          ['E706', STUDY_ID, 'S01', 'P007', 'VISIT 2', '2027-03-18'],
          ['E804', STUDY_ID, 'S02', 'P008', 'VISIT 1', '2027-02-26'],
          ['E805', STUDY_ID, 'S02', 'P008', 'VISIT 2', '2027-03-26'],
          ['E807', STUDY_ID, 'S02', 'P008', 'End of Treatment', '2027-04-19'],
        ],
      },
      LB: {
        columns: ['event_id', 'studyid', 'siteid', 'subjid', 'lb_dt', 'lbtstnam', 'lbstresn', 'lbstresu'],
        eventIdColumn: 'event_id',
        rows: [
          ['E105', STUDY_ID, 'S01', 'P001', '2027-01-18', 'Hemoglobin', 138, 'g/L'],
          ['E105', STUDY_ID, 'S01', 'P001', '2027-01-18', 'ALT', 22, 'U/L'],
          ['E108', STUDY_ID, 'S01', 'P001', '2027-02-15', 'Hemoglobin', 131, 'g/L'],
          ['E108', STUDY_ID, 'S01', 'P001', '2027-02-15', 'ALT', 35, 'U/L'],
          ['E305', STUDY_ID, 'S02', 'P003', '2027-01-24', 'Hemoglobin', 125, 'g/L'],
          ['E305', STUDY_ID, 'S02', 'P003', '2027-01-24', 'ALT', 18, 'U/L'],
          ['E405', STUDY_ID, 'S02', 'P004', '2027-01-28', 'Hemoglobin', 112, 'g/L'],
          ['E405', STUDY_ID, 'S02', 'P004', '2027-01-28', 'ALT', 41, 'U/L'],
          ['E505', STUDY_ID, 'S03', 'P005', '2027-02-01', 'Hemoglobin', 142, 'g/L'],
          ['E505', STUDY_ID, 'S03', 'P005', '2027-02-01', 'ALT', 27, 'U/L'],
          ['E605', STUDY_ID, 'S03', 'P006', '2027-02-06', 'Hemoglobin', 129, 'g/L'],
          ['E605', STUDY_ID, 'S03', 'P006', '2027-02-06', 'ALT', 30, 'U/L'],
          ['E705', STUDY_ID, 'S01', 'P007', '2027-02-18', 'Hemoglobin', 134, 'g/L'],
          ['E705', STUDY_ID, 'S01', 'P007', '2027-02-18', 'ALT', 24, 'U/L'],
        ],
      },
      Raw_AE: {
        columns: ['event_id', 'studyid', 'siteid', 'subjid', 'aeterm', 'aest_dt', 'aeen_dt', 'aetoxgr', 'aeser'],
        eventIdColumn: 'event_id',
        rows: [
          ['E106', STUDY_ID, 'S01', 'P001', 'Headache', '2027-02-03', '2027-02-10', 1, 'N'],
          ['E306', STUDY_ID, 'S02', 'P003', 'Nausea', '2027-02-08', '2027-02-19', 2, 'N'],
          ['E406', STUDY_ID, 'S02', 'P004', 'Pneumonia', '2027-02-13', '2027-03-08', 3, 'Y'],
          ['E410', STUDY_ID, 'S02', 'P004', 'Respiratory failure', '2027-03-15', '2027-03-15', 5, 'Y'],
          ['E606', STUDY_ID, 'S03', 'P006', 'Fatigue', '2027-03-05', null, 1, 'N'],
          ['E806', STUDY_ID, 'S02', 'P008', 'Rash', '2027-03-30', '2027-04-02', 1, 'N'],
        ],
      },
    },
    snapshots: [60, 120],
  };
}

/** Columns whose value is the date of the event that wrote the row. */
export const EVENT_DATE_COLUMNS = Object.freeze({
  SITE: 'site_active_dt',
  SUBJ: 'scrn_dt',
  ENROLL: 'enroll_dt',
  VISIT: 'visit_dt',
  LB: 'lb_dt',
  Raw_AE: 'aest_dt',
});
