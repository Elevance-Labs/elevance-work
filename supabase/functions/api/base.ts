// What every tool stands on: the few PostgREST calls they make (Db, so the
// browser tests run them on their in-memory database), a database refusal
// turned into words, reading arguments, and the company's days.

export type Row = Record<string, unknown>
export type Args = Record<string, unknown>

interface DbError {
  message: string
  code?: string
}
interface Result {
  data: unknown
  error: DbError | null
  count?: number | null
}
export interface Query extends PromiseLike<Result> {
  select(columns?: string, options?: { count?: "exact" }): Query
  eq(column: string, value: unknown): Query
  neq(column: string, value: unknown): Query
  gt(column: string, value: unknown): Query
  gte(column: string, value: unknown): Query
  lt(column: string, value: unknown): Query
  lte(column: string, value: unknown): Query
  in(column: string, values: readonly unknown[]): Query
  is(column: string, value: null): Query
  not(column: string, operator: string, value: unknown): Query
  or(filters: string): Query
  overlaps(column: string, values: readonly unknown[]): Query
  textSearch(column: string, query: string, options?: { type?: "websearch"; config?: string }): Query
  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): Query
  limit(n: number): Query
  range(from: number, to: number): Query
  maybeSingle(): PromiseLike<Result>
  single(): PromiseLike<Result>
}
export interface Db {
  from(table: string): {
    select(columns?: string, options?: { count?: "exact" }): Query
    insert(values: object | object[]): Query
    update(values: object): Query
    delete(): Query
  }
  rpc(fn: string, args?: object): PromiseLike<Result>
}

/** A refusal the caller should see as it is (a 4xx), not as a crash. */
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** The database's own rules reach the caller in their words; its internals don't. */
export function refusal(e: DbError): Error {
  const raw = e.message;
  switch (e.code) {
    case "42501":
      return new ApiError(403, /^permission denied|row-level security/.test(raw) ? "You don't have permission to do that." : raw);
    case "23505":
      return new ApiError(400, "That already exists: the name (or link) is taken.");
    case "23514":
      return new ApiError(400, /violates check constraint/.test(raw) ? "A value is empty, too long or out of range." : raw);
    case "23503":
      return new ApiError(400, /violates foreign key/.test(raw) ? "Something it refers to is no longer there." : raw);
    case "22023": case "22001": case "22003": case "22007": case "22008": case "22P02": case "P0001":
      return new ApiError(400, raw);
    default:
      return new Error(raw);
  }
}

/** A database answer, or the error it gave. */
export async function rows<T = Row>(q: PromiseLike<Result>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw refusal(error);
  return (data ?? []) as T[];
}
export async function row<T = Row>(q: PromiseLike<Result>): Promise<T | null> {
  const { data, error } = await q;
  if (error) throw refusal(error);
  return (data ?? null) as T | null;
}
/** Every row: PostgREST answers at most 1000 at a time. */
export async function allRows<T = Row>(query: () => Query): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const page = await rows<T>(query().order("id").range(from, from + 999));
    out.push(...page);
    if (page.length < 1000) return out;
  }
}
/** An update that touched nothing was refused by who may write it. */
export async function changed(q: Query, what: string): Promise<Row> {
  const r = await row(q.select("id").maybeSingle());
  if (!r) throw new ApiError(403, `You don't have permission to change ${what}.`);
  return r;
}

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

export const text = (v: unknown, field: string, max = 10000): string | undefined => {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") throw new ApiError(400, `${field} must be text.`);
  if (v.length > max) throw new ApiError(400, `${field} is longer than ${max} characters.`);
  return v;
};
export const need = (v: unknown, field: string) => {
  const s = text(v, field, 500)?.trim();
  if (!s) throw new ApiError(400, `${field} is required.`);
  return s;
};
export const list = (v: unknown, field: string): unknown[] => {
  if (!Array.isArray(v)) throw new ApiError(400, `${field} must be a list.`);
  return v;
};
/** A list of names, or one on its own. */
export const names = (v: unknown, field: string): string[] =>
  (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v]).map((x) => need(x, field));
export const flag = (v: unknown, field: string): boolean | undefined => {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "boolean") throw new ApiError(400, `${field} must be true or false.`);
  return v;
};
export const whole = (v: unknown, fallback: number, max: number) => {
  const n = v === undefined || v === null ? fallback : Number(v);
  return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), 0), max) : fallback;
};
/** A plain date (YYYY-MM-DD) that exists; null clears it. */
export const day = (v: unknown, field: string): string | null => {
  if (v === null || v === "") return null;
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const d = new Date(`${v}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v) return v;
  }
  throw new ApiError(400, `${field} must be a date, like 2026-01-31.`);
};
/** Items one by one, at most `max`; what one is refused for doesn't stop the rest. */
export async function each<T>(items: unknown[], max: number, field: string, label: (item: Row) => string | undefined, run: (item: Row, index: number) => Promise<T>) {
  if (!items.length || items.length > max) throw new ApiError(400, `Give 1 to ${max} ${field}.`);
  const done: T[] = [];
  const errors: { index: number; item?: string; error: string }[] = [];
  for (const [index, raw] of items.entries()) {
    const item = (raw && typeof raw === "object" ? raw : {}) as Row;
    try {
      done.push(await run(item, index));
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      const name = label(item);
      errors.push({ index, ...(name ? { item: name } : {}), error: e.message });
    }
  }
  return { done, errors };
}

// ---------------------------------------------------------------------------
// Days, by the company's clock (as cycles_sync has them)
// ---------------------------------------------------------------------------

const ZONE = "Asia/Karachi";
export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date());
export const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** When a day begins there, all year (no daylight saving). */
export const midnight = (date: string) => new Date(`${date}T00:00:00+05:00`).toISOString();
