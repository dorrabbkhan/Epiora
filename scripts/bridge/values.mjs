// Scalar conversion helpers for the independent bridge golden generator.


function parseBoolean(s) {
  switch (s.toLowerCase()) {
    case 'true': case 'yes': case '1': case 'checked': return true;
    case 'false': case 'no': case '0': case 'unchecked': return false;
    default: return null;
  }
}

function daysFromCivil(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor((yy >= 0 ? yy : yy - 399) / 400);
  const yoe = yy - era * 400;
  const mp = (m + 9) % 12;
  const doy = Math.floor((153 * mp + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function daysInMonth(y, m) {
  if ([1, 3, 5, 7, 8, 10, 12].includes(m)) return 31;
  if ([4, 6, 9, 11].includes(m)) return 30;
  if (m !== 2) return 0;
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
}

function isoDateShape(s) {
  return /^\d{4}-\d{2}-\d{2}/.test(s);
}

function parseIsoDate(s) {
  const match = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return daysFromCivil(Number(match[1]), Number(match[2]), Number(match[3]));
}

function parseOrderedDate(s, mdy) {
  const parts = s.split(/[/-]/);
  if (parts.length !== 3) return null;
  const first = Number(parts[0]);
  const second = Number(parts[1]);
  const year = Number(parts[2]);
  if (!Number.isInteger(first) || !Number.isInteger(second) || !Number.isInteger(year)) return null;
  return daysFromCivil(year, mdy ? first : second, mdy ? second : first);
}

function dateToIso(days) {
  if (days === null) return null;
  const z = days + 719468;
  const era = Math.floor((z >= 0 ? z : z - 146096) / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y0 = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = y0 + (m <= 2 ? 1 : 0);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseDateValue(s, validation) {
  if (isoDateShape(s)) {
    const days = parseIsoDate(s);
    return days === null ? null : dateToIso(days);
  }
  const v = validation || 'date_ymd';
  const days = v.endsWith('mdy') ? parseOrderedDate(s, true)
    : v.endsWith('dmy') ? parseOrderedDate(s, false)
      : parseIsoDate(s);
  return days === null ? null : dateToIso(days);
}

function stripZone(time) {
  if (time.endsWith('Z')) return time.slice(0, -1);
  const match = time.match(/([+-])(\d{2})(?::?(\d{2}))?$/);
  if (match && Number(match[2]) <= 23 && Number(match[3] || 0) <= 59) return time.slice(0, match.index);
  return time;
}

function parseTimeSeconds(s) {
  const clean = stripZone(s);
  const match = clean.match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  const sec = Number(match[3] || 0);
  if (h > 23 || m > 59 || sec > 59) return null;
  return h * 3600 + m * 60 + sec;
}

function timeText(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function parseDateTimeValue(s, validation) {
  let datePart;
  let timePart;
  if (isoDateShape(s)) {
    const pieces = s.split(/[T ]/, 2);
    datePart = pieces[0];
    timePart = s.slice(datePart.length + 1) || '00:00:00';
  } else {
    const pieces = s.split(/[T ]/, 2);
    if (!pieces[0]) return null;
    const mdy = validation?.endsWith('mdy') ? true : validation?.endsWith('dmy') ? false : null;
    if (mdy === null) return null;
    const days = parseOrderedDate(pieces[0], mdy);
    if (days === null) return null;
    datePart = dateToIso(days);
    timePart = pieces[1] || '00:00:00';
  }
  const days = parseIsoDate(datePart);
  const seconds = parseTimeSeconds(timePart);
  if (days === null || seconds === null) return null;
  return `${dateToIso(days)}T${timeText(seconds)}`;
}

const INTEGER = /^[+-]?\d+$/;
const REAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

export function convertCell(raw, field) {
  if (raw === null || raw === undefined) return null;
  const text = String(raw);
  const trimmed = text.trim();
  if (!trimmed) return null;
  switch (field.valueType) {
    case 'integer':
      return INTEGER.test(trimmed) && Number.isSafeInteger(Number(trimmed)) ? Number(trimmed) : null;
    case 'real':
      return REAL.test(trimmed) && Number.isFinite(Number(trimmed)) ? Number(trimmed) : null;
    case 'text':
      return text;
    case 'boolean':
      return parseBoolean(trimmed);
    case 'date':
      return parseDateValue(trimmed, field.validation);
    case 'time': {
      const seconds = parseTimeSeconds(trimmed);
      return seconds === null ? null : timeText(seconds);
    }
    case 'date_time':
      return parseDateTimeValue(trimmed, field.validation);
    default:
      throw new Error(`unknown value type ${field.valueType}`);
  }
}

