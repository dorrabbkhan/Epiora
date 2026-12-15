// Exact canonical-JSON helpers for typed record values. Integer JSON
// literals become bigint so i64 keys and diff values never pass through
// Number; serialisation writes those integers back as JSON numbers.

export function parseCanonicalJson(text: string): unknown {
  let pos = 0;

  function error(message: string): Error {
    return new Error(`canonical JSON at byte ${pos}: ${message}`);
  }

  function whitespace(): void {
    while (pos < text.length && /[\t\n\r ]/.test(text[pos]!)) pos += 1;
  }

  function literal(word: string, value: unknown): unknown {
    if (!text.startsWith(word, pos)) throw error(`expected ${word}`);
    pos += word.length;
    return value;
  }

  function stringValue(): string {
    const start = pos;
    if (text[pos] !== '"') throw error('expected a string');
    pos += 1;
    while (pos < text.length) {
      const ch = text[pos];
      if (ch === '\\') {
        pos += 2;
      } else if (ch === '"') {
        pos += 1;
        return JSON.parse(text.slice(start, pos)) as string;
      } else {
        pos += 1;
      }
    }
    throw error('unterminated string');
  }

  function numberValue(): number | bigint {
    const start = pos;
    if (text[pos] === '-') pos += 1;
    if (text[pos] === '0') {
      pos += 1;
    } else if (text[pos] !== undefined && /[1-9]/.test(text[pos]!)) {
      while (pos < text.length && /[0-9]/.test(text[pos]!)) pos += 1;
    } else {
      throw error('expected a number');
    }
    let integral = true;
    if (text[pos] === '.') {
      integral = false;
      pos += 1;
      if (text[pos] === undefined || !/[0-9]/.test(text[pos]!)) {
        throw error('expected fraction digits');
      }
      while (pos < text.length && /[0-9]/.test(text[pos]!)) pos += 1;
    }
    if (text[pos] === 'e' || text[pos] === 'E') {
      integral = false;
      pos += 1;
      if (text[pos] === '+' || text[pos] === '-') pos += 1;
      if (text[pos] === undefined || !/[0-9]/.test(text[pos]!)) {
        throw error('expected exponent digits');
      }
      while (pos < text.length && /[0-9]/.test(text[pos]!)) pos += 1;
    }
    const raw = text.slice(start, pos);
    return integral ? BigInt(raw) : Number(raw);
  }

  function arrayValue(): unknown[] {
    const out: unknown[] = [];
    pos += 1;
    whitespace();
    if (text[pos] === ']') {
      pos += 1;
      return out;
    }
    for (;;) {
      out.push(value());
      whitespace();
      if (text[pos] === ']') {
        pos += 1;
        return out;
      }
      if (text[pos] !== ',') throw error('expected , or ]');
      pos += 1;
    }
  }

  function objectValue(): Record<string, unknown> {
    const out = Object.create(null) as Record<string, unknown>;
    pos += 1;
    whitespace();
    if (text[pos] === '}') {
      pos += 1;
      return out;
    }
    for (;;) {
      whitespace();
      const key = stringValue();
      whitespace();
      if (text[pos] !== ':') throw error('expected :');
      pos += 1;
      out[key] = value();
      whitespace();
      if (text[pos] === '}') {
        pos += 1;
        return out;
      }
      if (text[pos] !== ',') throw error('expected , or }');
      pos += 1;
    }
  }

  function value(): unknown {
    whitespace();
    const ch = text[pos];
    if (ch === '"') return stringValue();
    if (ch === '[') return arrayValue();
    if (ch === '{') return objectValue();
    if (ch === '-' || (ch !== undefined && /[0-9]/.test(ch))) return numberValue();
    if (ch === 't') return literal('true', true);
    if (ch === 'f') return literal('false', false);
    if (ch === 'n') return literal('null', null);
    throw error('expected a JSON value');
  }

  const parsed = value();
  whitespace();
  if (pos !== text.length) throw error('trailing input');
  return parsed;
}

/** JSON.stringify with object keys sorted and bigint emitted as its
 *  exact decimal JSON number. Canonical row values contain no undefined,
 *  functions or symbols; undefined object properties are omitted, the
 *  same shape serde uses for absent optional metadata. */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'string':
    case 'number':
    case 'boolean':
      return JSON.stringify(value);
    case 'bigint':
      return value.toString();
    case 'object':
      if (Array.isArray(value)) {
        return `[${value
          .map((item) => (item === undefined ? 'null' : canonicalJson(item)))
          .join(',')}]`;
      }
      return `{${Object.keys(value as Record<string, unknown>)
        .sort()
        .flatMap((key) => {
          const child = (value as Record<string, unknown>)[key];
          return child === undefined
            ? []
            : [`${JSON.stringify(key)}:${canonicalJson(child)}`];
        })
        .join(',')}}`;
    default:
      throw new TypeError(`canonical JSON cannot write ${typeof value}`);
  }
}
