// An issue filter as a query: a saved filter's own form (saved_filters.query,
// written by the app from lib/filters.ts), applied as the Issues page applies
// it. This mirrors applyFilter there, which the function can't import (it is
// bundled for the browser); test/api.test.tsx runs both on the same filters
// and compares. Change them together.
import { addDays, midnight, type Query, type Row } from "./base.ts";

export type IssueQuery = Record<string, string | string[]>

export interface FilterContext {
  me: string
  statuses: { id: string; category: string }[]
  currentCycleIds: string[]
  upcomingCycleIds: string[]
  epicTypeIds: string[]
  fields: { id: string; kind: string }[]
  today: string
}

const PLACES = ["triage", "worklog", "board", "cycle"];
const NO_ID = "00000000-0000-0000-0000-000000000000";
const NONE = "none";
const NO_VALUE = "__none";

export const SORTS = ["updated", "created", "priority", "key", "due", "rank"];

/** The days a date filter means, both included; null: any. */
export function dateBounds(spec: string, today: string): { from?: string; to?: string; none?: boolean } | null {
  if (spec === NONE) return { none: true };
  if (spec === "today") return { from: today, to: today };
  if (spec === "overdue") return { to: addDays(today, -1) };
  if (spec === "week") return { from: today, to: addDays(today, 7) };
  if (spec === "month") return { from: today, to: addDays(today, 30) };
  const ago = /^(\d{1,3})d$/.exec(spec);
  if (ago) return { from: addDays(today, -Number(ago[1])), to: today };
  const range = /^(\d{4}-\d{2}-\d{2})?\.\.(\d{4}-\d{2}-\d{2})?$/.exec(spec);
  if (range && (range[1] || range[2])) return { ...(range[1] && { from: range[1] }), ...(range[2] && { to: range[2] }) };
  return null;
}

/** A number filter's ends (`min..max`), or none; null: any. */
export function numberBounds(spec: string): { min?: number; max?: number; none?: boolean } | null {
  if (spec === NONE) return { none: true };
  const m = /^(-?\d+(?:\.\d+)?)?\.\.(-?\d+(?:\.\d+)?)?$/.exec(spec);
  if (!m || (!m[1] && !m[2])) return null;
  return { ...(m[1] && { min: Number(m[1]) }), ...(m[2] && { max: Number(m[2]) }) };
}

const quoted = (v: string) => `"${v.replace(/[\\"]/g, "\\$&")}"`;

export function applyQuery(query: Query, filter: Row, ctx: FilterContext): Query {
  let q = query;
  const many = (k: string) => (Array.isArray(filter[k]) ? (filter[k] as unknown[]).filter((x): x is string => typeof x === "string") : []);
  const one = (k: string) => (typeof filter[k] === "string" ? (filter[k] as string) : "");
  const asMe = (ids: string[]) => [...new Set(ids.map((x) => (x === "me" ? ctx.me : x)))];
  const idsOrNone = (column: string, values: string[]) => {
    const ids = values.filter((v) => v !== NONE);
    if (!values.includes(NONE)) {
      if (ids.length) q = q.in(column, ids);
    } else q = ids.length ? q.or(`${column}.is.null,${column}.in.(${ids.join(",")})`) : q.is(column, null);
  };
  const instant = (column: string, spec: string) => {
    const b = dateBounds(spec, ctx.today);
    if (!b) return;
    if (b.none) q = q.is(column, null);
    if (b.from) q = q.gte(column, midnight(b.from));
    if (b.to && b.to < ctx.today) q = q.lt(column, midnight(addDays(b.to, 1)));
  };
  const plainDate = (column: string, spec: string) => {
    const b = dateBounds(spec, ctx.today);
    if (!b) return;
    if (b.none) q = q.is(column, null);
    if (b.from) q = q.gte(column, b.from);
    if (b.to) q = q.lte(column, b.to);
  };
  const aged = (column: string, spec: string) => {
    const b = numberBounds(spec);
    if (!b) return;
    q = q.is("resolved_at", null);
    const ago = (days: number | undefined) => (days === undefined ? "" : addDays(ctx.today, -Math.min(Math.max(days, 0), 36500)));
    instant(column, b.none ? NONE : `${ago(b.max)}..${ago(b.min)}`);
  };

  if (many("projects").length) q = q.in("project_id", many("projects"));
  if (many("types").length) q = q.in("type_id", many("types"));
  const [statuses, categories] = [many("statuses"), many("categories")];
  if (statuses.length || categories.length) {
    q = q.in("status_id", ctx.statuses.filter((s) => (!statuses.length || statuses.includes(s.id)) &&
      (!categories.length || categories.includes(s.category))).map((s) => s.id));
  }
  // Open work in Triage or the Worklog has no status.
  if (statuses.length) q = q.or("place.in.(board,cycle),resolved_at.not.is.null");
  if (many("priorities").length) q = q.in("priority", many("priorities"));

  idsOrNone("assignee_id", asMe(many("assignees")));
  const assigned = many("coassignees");
  if (assigned.length) {
    const ids = asMe(assigned.filter((v) => v !== NONE));
    if (!assigned.includes(NONE)) q = q.overlaps("coassignee_ids", ids);
    else q = ids.length ? q.or(`coassignee_ids.eq.{},coassignee_ids.ov.{${ids.join(",")}}`) : q.eq("coassignee_ids", "{}");
  }
  if (many("involved").length) {
    const ids = asMe(many("involved")).join(",");
    q = q.or(`assignee_id.in.(${ids}),coassignee_ids.ov.{${ids}}`);
  }
  idsOrNone("reporter_id", asMe(many("reporters")));
  idsOrNone("created_by", asMe(many("creators")));

  // Cycles were once chosen among the places.
  let places = many("places");
  let cycles = many("cycles");
  if (places.length && !places.some((p) => PLACES.includes(p))) [places, cycles] = [[], [...new Set([...cycles, ...places])]];
  if (places.length) {
    const cycleIds = [...new Set(places.flatMap((p) => (p === "current" ? ctx.currentCycleIds : PLACES.includes(p) ? [] : [p])))];
    const known = places.filter((p) => PLACES.includes(p));
    q = cycleIds.length ? q.or(`place.in.(${known.join(",")}),cycle_id.in.(${cycleIds.join(",")})`) : q.in("place", known);
  }
  if (cycles.length) {
    const ids = [...new Set(cycles.flatMap((c) => (c === "current" ? ctx.currentCycleIds : c === "upcoming" ? ctx.upcomingCycleIds : [c])))];
    idsOrNone("cycle_id", ids.length ? ids : [NO_ID]);
  }
  idsOrNone("release_id", many("releases"));

  const epics = many("epics");
  if (epics.includes(NONE)) {
    const ids = epics.filter((e) => e !== NONE);
    if (ids.length) {
      const noEpic = ctx.epicTypeIds.length ? `and(epic_id.is.null,type_id.not.in.(${ctx.epicTypeIds.join(",")}))` : "epic_id.is.null";
      q = q.or(`epic_id.in.(${ids.join(",")}),${noEpic}`);
    } else {
      q = q.is("epic_id", null);
      if (ctx.epicTypeIds.length) q = q.not("type_id", "in", `(${ctx.epicTypeIds.join(",")})`);
    }
  } else if (epics.length) q = q.in("epic_id", epics);
  if (many("parents").length) q = q.in("parent_id", many("parents"));
  if (many("labels").length) q = q.overlaps("labels", many("labels"));

  const words = one("text").trim();
  if (/^[a-z][a-z0-9]{1,9}-\d+$/i.test(words)) q = q.eq("key", words.toUpperCase());
  else if (words) q = q.textSearch("search", words, { type: "websearch", config: "simple" });

  if (one("resolution") === "unresolved") q = q.is("resolved_at", null);
  if (one("resolution") === "resolved") q = q.not("resolved_at", "is", null);
  instant("created_at", one("created"));
  instant("updated_at", one("updated"));
  instant("resolved_at", one("resolved"));
  plainDate("start_date", one("start"));
  plainDate("due_date", one("due"));
  if (one("due") === "overdue") q = q.is("resolved_at", null);
  const effort = numberBounds(one("points"));
  if (effort?.none) q = q.is("story_points", null);
  if (effort?.min !== undefined) q = q.gte("story_points", effort.min);
  if (effort?.max !== undefined) q = q.lte("story_points", effort.max);
  aged("active_since", one("age"));
  aged("status_since", one("statusAge"));
  if (one("flagged") === "yes") q = q.not("flag_reason", "is", null);
  if (one("flagged") === "no") q = q.is("flag_reason", null);

  for (const key of Object.keys(filter)) {
    const field = key.startsWith("cf.") && ctx.fields.find((f) => f.id === key.slice(3));
    if (field && many(key).length) for (const condition of customConditions(field, many(key), ctx, asMe)) q = q.or(condition);
  }

  switch (one("sort")) {
    case "created": return q.order("created_at", { ascending: false });
    case "priority": return q.order("priority").order("updated_at", { ascending: false });
    case "key": return q.order("project_id").order("number", { ascending: false });
    case "due": return q.order("due_date", { nullsFirst: false }).order("priority");
    case "rank": return q.order("rank");
    default: return q.order("updated_at", { ascending: false });
  }
}

/** What a custom field's filter asks: or(…) bodies, all of which must hold. */
function customConditions(field: { id: string; kind: string }, values: string[], ctx: FilterContext, asMe: (ids: string[]) => string[]): string[] {
  const text = `custom->>${field.id}`;
  const json = `custom->${field.id}`;
  const chosen = values.filter((v) => v !== NO_VALUE);
  const empty = values.includes(NO_VALUE) ? [`${text}.is.null`] : [];
  const anyOf = (conditions: string[]) => (conditions.length ? [conditions.join(",")] : []);
  switch (field.kind) {
    case "select": case "user": {
      const ids = field.kind === "user" ? asMe(chosen) : chosen;
      return anyOf([...(ids.length ? [`${text}.in.(${ids.map(quoted).join(",")})`] : []), ...empty]);
    }
    case "multi_select":
      return anyOf([...chosen.map((v) => `${json}.cs.${quoted(JSON.stringify([v]))}`), ...empty]);
    case "checkbox":
      if (chosen.includes("yes") === chosen.includes("no")) return [];
      return chosen.includes("yes") ? [`${text}.eq.true`] : [`${text}.is.null,${text}.eq.false`];
    case "number": {
      if (empty.length) return empty;
      const b = numberBounds(chosen[0] ?? "");
      return [...(b?.min !== undefined ? [`${json}.gte.${b.min}`] : []), ...(b?.max !== undefined ? [`${json}.lte.${b.max}`] : [])];
    }
    case "date": {
      if (empty.length) return empty;
      const b = dateBounds(chosen[0] ?? "", ctx.today);
      return [...(b?.from ? [`${text}.gte.${b.from}`] : []), ...(b?.to ? [`${text}.lte.${b.to}`] : [])];
    }
    default: {
      const words = (chosen[0] ?? "").trim();
      return empty.length ? empty : words ? [`${text}.ilike.${quoted(`%${words.replace(/[\\%_]/g, "\\$&")}%`)}`] : [];
    }
  }
}
