export interface Hasher {
  /** Feeds one safe integer (as two 32-bit words, so 64-bit two's complement is exact). */
  int(value: number): void;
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
  return {
    int(value) {
      word(value >>> 0);
      word(Math.floor(value / 0x1_0000_0000) | 0);
    },
    digest() {
      let f = h ^ (words * 4);
      f = Math.imul(f ^ (f >>> 16), 0x85ebca6b);
      f = Math.imul(f ^ (f >>> 13), 0xc2b2ae35);
      return (f ^ (f >>> 16)) >>> 0;
    },
  };
}
