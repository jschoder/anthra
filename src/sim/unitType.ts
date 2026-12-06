/** A UnitType (SimCore). Its fields arrive with units (ticket 05). */
export interface UnitType {
  readonly id: string;
}

/** Injected into `createMatch`, never imported by SimCore (ADR 0013). */
export type UnitTypeRegistry = Readonly<Record<string, UnitType>>;
