// Program editor, cleaning dialogs and working-view copy (v1.1 Task
// 16). Kept outside strings.ts after its Task 16 split so no strings
// file crosses the 400-line rule.
export const pt = {
  commands: {
    select: 'SELECT',
    sort: 'SORT',
    define: 'DEFINE',
    assign: 'ASSIGN',
    recode: 'RECODE',
    merge: 'MERGE',
    relate: 'RELATE',
    delete: 'DELETE',
  },
  session: {
    openFailed:
      'The working-view session could not be opened. Procedures still run on the dataset version.',
  },
  editor: {
    label: 'Program',
    runAll: 'Run all',
    runSelection: 'Run selection',
    openProgram: 'Open program',
    saveProgram: 'Save program',
    programName: 'Program name',
    saved: 'Program saved.',
    warnings: 'Program warnings',
    unsupportedList: 'Unsupported commands',
    output: 'Program output',
    listRows: (shown: number, total: number) => `Showing first ${shown} of ${total} rows`,
    functionNotes:
      'YEARS and MONTHS count completed calendar units (31 January to 28 February is 0 months), and DAYS counts whole days. Runnable Epi Info rejects LOG; Epiora supports LOG as base-10 logarithm from implementation-source evidence.',
    syntaxPrefix: 'line',
  },
  workingView: {
    title: 'Working view',
    sourceVersion: 'source version',
    recipeStep: 'recipe step',
    recipeSteps: 'recipe steps',
    rows: 'rows',
    saveVersion: 'Save as new version',
    savedVersion: 'Saved as version',
    undo: 'Undo last step',
    close: 'Close working view',
    recipe: 'Recipe',
    empty: 'No recipe steps.',
  },
  dialogs: {
    apply: 'Apply',
    selectNote:
      'Selecting “<>” a value includes missing values; “= (.)” tests whether a value is missing.',
    sortNote: 'Missing values sort first in ascending order and last in descending order.',
    mergeNote:
      'Bare MERGE is match-or-insert; when source keys repeat, the last source row wins and can hide earlier source rows — this is Epiora’s choice.',
    defineNote: 'DEFINE x = expression creates a zero-filled column; it does not evaluate the expression. A well-typed function expression is zero-filled too, as Epiora’s compatibility extension.',
    defineMode: 'Definition mode',
    defineTyped: 'Typed column',
    defineExpressionMode: 'Expression column',
    defineName: 'Name',
    defineType: 'Type',
    defineExpression: 'Expression',
    defineTypeNumeric: 'NUMERIC',
    defineTypeTextInput: 'TEXTINPUT',
    defineTypeYn: 'YN',
    defineTypeDate: 'DATEFORMAT',
    defineTypeTime: 'TIMEFORMAT',
    defineTypeDateTime: 'DATETIMEFORMAT',
    mergeMode: 'Mode',
    mergeMatchOrInsert: 'Match or insert',
    mergeUpdate: 'Update only',
    mergeAppend: 'Append all',
    assignNote:
      'For TEXTINPUT variables, a literal value is uppercased; a value taken from a field keeps its case.',
    relateNote:
      'Leave the key fields empty to use the project’s stored link for the dataset pair, when one exists.',
    relateDataset: 'Target dataset',
    relateDestinationKey: 'Destination key',
    relateSourceKey: 'Source key',
    relateJoinMode: 'Join mode',
    relateMatching: 'Matching rows only',
    relateAll: 'All rows (ALL)',
    deleteNote:
      'On a plain table without RecStatus, DELETE cannot be undone in this session and UNDELETE restores nothing.',
    recodeNote:
      'Ranges include both ends. ELSE catches only values no rule matched; missing values stay missing, ELSE or not.',
  },
  data: {
    linkedDatasets: 'Linked datasets',
    none: 'No linked datasets.',
    labels: 'Labels',
    codes: 'Codes',
  },
  result: {
    mayDiffer:
      'The program contains unsupported data-changing commands, so this result may differ from Epi Info.',
  },
} as const;
