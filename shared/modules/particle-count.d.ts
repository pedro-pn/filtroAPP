export type ParticleStandard = 'NAS1638' | 'ISO4406';
export type ParticleCountMode = 'automatico' | 'manual';
export type ParticleOrderBasis = 'datetime' | 'testNumber' | 'result';

export interface ParticleRow {
  size: string;
  count: number | null;
  countEstimated: boolean;
  code: string | null;
  codeEstimated: boolean;
  /** Código impresso com ">" (faixa com poucas partículas no LCM30). Ausente em leituras antigas. */
  codeAbove?: boolean;
}

export interface ParticleTicket {
  index: number;
  instrument: string | null;
  serialNumber: string | null;
  testNumber: string | null;
  testId: string | null;
  date: string | null;
  time: string | null;
  standard: ParticleStandard | null;
  result: string | null;
  moisture: string | null;
  rows: ParticleRow[];
  raw: { date: string | null; time: string | null; standard: string | null; result: string | null };
  checks?: ParticleTicketCheck;
}

export interface ParticleTicketCheck {
  confirmed: boolean;
  divergences: string[];
  notes: string[];
}

export interface ParticleEntry {
  storagePath: string;
  ticket: ParticleTicket;
}

export interface ParticleCheckedEntry extends ParticleEntry {
  checks: ParticleTicketCheck;
}

export interface ParticleSelection {
  initial: ParticleCheckedEntry | null;
  final: ParticleCheckedEntry | null;
  intermediates: ParticleCheckedEntry[];
  standard: ParticleStandard | null;
  orderBasis: ParticleOrderBasis | null;
  warnings: string[];
  ignored: { unconfirmed: number; duplicates: number };
  fillable: boolean;
}

export interface ParticleFieldValues {
  initialNas: string;
  finalNas: string;
  initialIso: string;
  finalIso: string;
}

export declare const PARTICLE_STANDARDS: Readonly<{ NAS: 'NAS1638'; ISO: 'ISO4406' }>;
export declare const PARTICLE_STANDARD_LABELS: Readonly<Record<ParticleStandard, string>>;
export declare const NAS_SIZES: readonly string[];
export declare const ISO_SIZES: readonly string[];
export declare const PARTICLE_COUNT_MODES: Readonly<{ AUTO: 'automatico'; MANUAL: 'manual' }>;
export declare const NAS_CLASSES: readonly string[];
export declare const NAS_LIMITS: Readonly<Record<string, readonly number[]>>;
export declare const NAS_ABOVE_12: '99';
export declare const ISO_LIMITS_PER_ML: readonly number[];

export declare function parseParticleCount(value: unknown): { count: number | null; estimated: boolean };
export declare function parseParticleCode(value: unknown): { code: string | null; estimated: boolean };
export declare function normalizeParticleSize(value: unknown): { size: string | null; estimated: boolean };
export declare function parseTicketDate(value: unknown): string | null;
export declare function parseTicketTime(value: unknown): string | null;
export declare function normalizeTicket(raw: unknown, index?: number): ParticleTicket;
export declare function nasCodeForCount(size: string, count: number | null): string | null;
export declare function isoCodeForCount(countPer100ml: number | null): string | null;
export declare function checkTicket(ticket: ParticleTicket | null | undefined): ParticleTicketCheck;
export declare function ticketIdentity(ticket: ParticleTicket | null | undefined): string;
export declare function ticketSeverity(ticket: ParticleTicket | null | undefined): number[] | null;
export declare function formatTicketDate(ymd: string | null | undefined): string;
export declare const MISSING_FINAL_WARNING: string;
/** Avisos do formulário: sem o serviço finalizado, a falta da final não é aviso. */
export declare function particleCountWarnings(selection: ParticleSelection | null | undefined, options?: { serviceFinalized?: boolean }): string[];
export declare function selectInitialFinal(
  entries: ParticleEntry[],
  options?: { serviceStartDate?: string | null; reportDate?: string | null; counterSerial?: string | null }
): ParticleSelection;
export declare function particleCountFieldValues(selection: ParticleSelection | null | undefined): ParticleFieldValues;
export declare function resolveParticleCountMode(data: unknown): ParticleCountMode;
export declare function formatParticleClass(value: unknown): string;
export declare function formatParticleCount(count: number | null | undefined, estimated?: boolean): string;
export declare function formatParticleCode(code: string | null | undefined, estimated?: boolean, above?: boolean): string;
export declare function particleStandardLabel(standard: ParticleStandard | null | undefined): string;
