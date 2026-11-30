// Migration report, own-output comparison and command-register copy
// (v1.1 Task 17). Kept outside strings.ts after the existing
// error/program string splits so no strings file crosses the size rule.
export const reportStrings = {
  // Migration report and public command register (v1.1 plan Task 17,
  // spec §6.2/§7.3).
  report: {
    title: 'Migration report',
    backToProject: 'Back to project',
    download: 'Download report as HTML',
    importSection: 'Import',
    entriesCaption: 'Import report entries',
    kindCol: 'Kind',
    itemCol: 'Item',
    reasonCol: 'Reason',
    recordsSuffix: 'records',
    fieldsSuffix: 'fields',
    fieldCol: 'Field',
    legacyTypeCol: 'Legacy type',
    epioraTypeCol: 'Epiora type',
    programs: 'Programs',
    programCol: 'Program',
    supportedCol: 'Supported commands',
    unsupportedCol: 'Unsupported commands',
    none: '—',
    validation: 'Validation',
    statisticCol: 'Statistic',
    methodCol: 'Method',
    referencesCol: 'References',
    worstErrorCol: 'Worst observed error',
    ownOutput: 'Your own output',
    ownOutputIntro:
      'Choose HTML output files saved by Epi Info 7. Epiora re-runs matching saved programs and compares every mapped number.',
    chooseOutputs: 'Choose Epi Info output files',
    comparing: 'Re-running programs and comparing output…',
    noMatchingPrograms: 'No saved program matches a command in the chosen output.',
    fileCol: 'File',
    commandCol: 'Command',
    labelCol: 'Label',
    ei7ValueCol: 'Epi Info 7 value',
    epioraValueCol: 'Epiora value',
    statusCol: 'Status',
    equal: 'Equal',
    different: 'Different',
    missing: 'Not matched',
    comparedSuffix: 'numbers compared',
    loadError: 'The migration report could not be loaded.',
    notLegacy: 'This project has no legacy migration report.',
  },
  register: {
    title: 'Command register',
    link: 'Command register',
    intro:
      'Every Epi Info 7 command, expression function, field type and module feature, with its Epiora support status and target version.',
    commands: 'Commands',
    functions: 'Functions',
    fieldTypes: 'Field types',
    modules: 'Modules',
    nameCol: 'Name',
    grammarCol: 'Grammar',
    statusCol: 'Status',
    dataCol: 'Affects data',
    versionCol: 'Version',
    optionsCol: 'Options',
    reasonCol: 'Reason',
    methodCol: 'Method choice',
    typeCol: 'Epiora type',
    moduleCol: 'Module',
    featureCol: 'Feature',
    yes: 'yes',
    no: 'no',
    notAvailable: '—',
    error: 'The command register could not be loaded.',
  },
  methodChoices: {
    scalarFunctions:
      'Method choices (Task 14): entry 7 — DAYS whole-day and YEARS/MONTHS completed calendar units; entry 8 — ABS/TRUNC propagate missing instead of reproducing EI7\'s null-reference crash; entry 11 — FORMAT numeric pictures (`FORMAT(x, "0.00")`; Epiora currently returns `ToString()` for non-date patterns); entry 13 — LOG support and base choice.',
    commands: {
      ASSIGN:
        'Method choice (Task 14 entry 10): TEXTINPUT immediate ASSIGN uppercases; field-dependent assignment preserves case.',
      DEFINE:
        'Method choice (Task 14 entry 9): `DEFINE var = expr` zero-initialises instead of evaluating; Epiora currently applies the same rule even to function expressions EI7 rejects.',
      DELETE:
        'Method choice (Task 14 entry 12): raw tables drop rows from the working view irrecoverably for the session; RecStatus project rows are deletion marks.',
      FREQ:
        "Method choice (Task 14): Epiora keeps `total`/`missing` distinct and `missing` last; EI7's missing-first display Total is corpus-comparison mapping.",
      MERGE:
        'Method choice (Task 14 entry 5, owner PR #111 option A): bare MERGE is EI7 match-or-insert, but the fixture pins only the updated/inserted counts. Duplicate-key last-wins is Epiora\'s hand-computed choice, not measured EI7; UPDATE update-only and APPEND unconditional are likewise Epiora choices because EI7 crashes on the option words.',
      RECODE:
        'Method choice (Task 14): range ends inclusive; ELSE does not recode a missing source.',
      SELECT:
        'Method choice (Task 14): missing-comparison semantics match EI7 (`<> value` includes missing; `(.)` tests missing), with an assumption note recommended.',
      SET:
        'Method choice (Task 14 entry 12): PROCESS changes the visibility of RecStatus deletion marks; it cannot restore rows deleted from a raw table.',
      SORT:
        "Method choice (Task 14): missing first ascending and last descending, matching EI7 rather than R's default.",
      UNDELETE: 'Method choice: Task 14 entry 12.',
    },
  },
} as const;
