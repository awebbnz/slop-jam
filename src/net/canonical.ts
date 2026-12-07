// Canonical JSON for hashing (commit hashes, state hashes, the rules fingerprint).

function isTyped(v: object): v is ArrayLike<number> {
  return ArrayBuffer.isView(v) && !(v instanceof DataView);
}

function write(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'number':
      if (!Number.isFinite(value)) throw new Error(`canonicalJson: ${String(value)} is not a JSON number`);
      return JSON.stringify(value + 0);
    case 'boolean':
      return value ? 'true' : 'false';
    case 'string':
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value) || isTyped(value)) {
        const parts: string[] = [];
        for (let i = 0; i < value.length; i++) {
          const v: unknown = value[i];
          parts.push(v === undefined || typeof v === 'function' ? 'null' : write(v));
        }
        return `[${parts.join(',')}]`;
      }
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      const parts: string[] = [];
      for (const k of keys) {
        const v = obj[k];
        if (v === undefined || typeof v === 'function') continue;
        parts.push(`${JSON.stringify(k)}:${write(v)}`);
      }
      return `{${parts.join(',')}}`;
    }
    default:
      throw new Error(`canonicalJson: cannot encode a ${typeof value}`);
  }
}

/**
 * JSON text of `value` that is the same for equal values however they were built:
 *  - object keys in ascending UTF-16 code unit order (compare with < and >, never localeCompare);
 *  - properties whose value is undefined or a function are skipped (as JSON.stringify does);
 *  - arrays in index order; an undefined or function element becomes null;
 *  - typed arrays as arrays of numbers;
 *  - strings and numbers as JSON.stringify writes them (-0 becomes 0); NaN and Infinity throw;
 *  - no whitespace.
 * canonicalJson(JSON.parse(canonicalJson(x))) === canonicalJson(x).
 */
export function canonicalJson(value: unknown): string {
  return write(value);
}
