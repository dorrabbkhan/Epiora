// REDCap raw-export layout validation used before pinned fixture bytes are accepted.

import { csvTable } from './tabular.mjs';

function redcapChoiceCodes(raw) {
  return raw.split('|').flatMap((piece) => {
    const trimmed = piece.trim();
    if (!trimmed) return [];
    const comma = trimmed.indexOf(',');
    return [(comma >= 0 ? trimmed.slice(0, comma) : trimmed).trim()].filter(Boolean);
  });
}

export function validateRedcapLayout(project, files) {
  const dictionary = csvTable('dictionary', files['dictionary.csv'], ',');
  const data = csvTable('data', files['data.csv'], ',');
  if (dictionary.rows.length === 0 || data.headers.length === 0) throw new Error(`${project}: empty REDCap export`);
  const recordField = dictionary.rows[0][0];
  if (!recordField || data.headers[0] !== recordField) {
    throw new Error(`${project}: first raw-export column is not the dictionary record identifier`);
  }
  const instruments = new Set();
  for (const row of dictionary.rows) {
    const [fieldName, formName, , fieldType, , choices = ''] = row;
    if (formName) instruments.add(formName);
    if (fieldType?.toLowerCase() === 'checkbox') {
      for (const code of redcapChoiceCodes(choices)) {
        const column = `${fieldName}___${code}`;
        if (!data.headers.includes(column)) throw new Error(`${project}: checkbox raw-export column ${column} is missing`);
      }
    }
  }
  for (const instrument of instruments) {
    if (!data.headers.includes(`${instrument}_complete`)) throw new Error(`${project}: completion column for ${instrument} is missing`);
  }
  if (project === 'longitudinal') {
    for (const name of ['arm.csv', 'event.csv']) if (!files[name]) throw new Error(`${project}: missing ${name}`);
    if (!data.headers.includes('redcap_event_name')) throw new Error(`${project}: data.csv lacks redcap_event_name`);
    const arm = csvTable('arm', files['arm.csv'], ',');
    const event = csvTable('event', files['event.csv'], ',');
    if (arm.headers[0] !== 'arm_num' || arm.headers[1] !== 'name') throw new Error(`${project}: arm.csv is not in REDCap arm export layout`);
    if (!event.headers.includes('unique_event_name') || !event.headers.includes('arm_num')) {
      throw new Error(`${project}: event.csv is not in REDCap event export layout`);
    }
  }
  if (project === 'longitudinal-with-repeating-instrument') {
    for (const name of ['redcap_event_name', 'redcap_repeat_instrument', 'redcap_repeat_instance']) {
      if (!data.headers.includes(name)) throw new Error(`${project}: data.csv lacks ${name}`);
    }
    const instrumentColumn = data.headers.indexOf('redcap_repeat_instrument');
    if (!data.rows.some((row) => row[instrumentColumn] !== '')) throw new Error(`${project}: no repeating instrument rows are present`);
  }
  if (project === 'validation-types-1' && !files['project.xml']) throw new Error(`${project}: missing project.xml`);
}
