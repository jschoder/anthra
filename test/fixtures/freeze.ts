/**
 * Freezes `value` and everything reachable from it, so any write to it throws (test modules are strict). Typed arrays
 * can't be frozen and are left writable: tests that freeze a view also compare it with a clone taken before.
 */
export function deepFreeze<T>(value: T): T {
  if (ArrayBuffer.isView(value)) return value;
  if ((typeof value === 'object' && value !== null) || typeof value === 'function') {
    if (Object.isFrozen(value)) return value;
    Object.freeze(value);
    for (const key of Reflect.ownKeys(value)) deepFreeze((value as Record<PropertyKey, unknown>)[key]);
  }
  return value;
}
