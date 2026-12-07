export interface Hasher {
  /** Feeds one safe integer (as two 32-bit words, so 64-bit two's complement is exact). */
  int(value: number): void;
  /** Feeds plain data ([18]'s value rule) as canonical JSON: object keys sorted, so key order never matters. */
  plain(value: unknown): void;
  /** The uint32 hash of everything fed so far. */
  digest(): number;
}

/** MurmurHash3 (x86, 32-bit) over 32-bit words: integer maths only, identical in every JS engine. */
export function createHasher(): Hasher {
  let h = 0;
  let words = 0;
  const word = (value: number) => {
    let k = Math.imul(value, 0xcc9e2d51);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, 0x1b873593);
    h ^= k;
    h = (h << 13) | (h >>> 19);
    h = (Math.imul(h, 5) + 0xe6546b64) | 0;
    words++;
  };
  const int = (value: number) => {
    word(value >>> 0);
    word(Math.floor(value / 0x1_0000_0000) | 0);
  };
  return {
    int,
    plain(value) {
      const json = JSON.stringify(value, (_key, v: unknown) =>
        typeof v === 'object' && v !== null && !Array.isArray(v)
          ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]]))
          : v,
      );
      int(json.length);
      for (let k = 0; k < json.length; k++) word(json.charCodeAt(k));
    },
    digest() {
      let f = h ^ (words * 4);
      f = Math.imul(f ^ (f >>> 16), 0x85ebca6b);
      f = Math.imul(f ^ (f >>> 13), 0xc2b2ae35);
      return (f ^ (f >>> 16)) >>> 0;
    },
  };
}
