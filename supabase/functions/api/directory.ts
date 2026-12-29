// Names for ids and back: the people, projects, workflow, cycles, releases
// and fields the caller can see. An AI tool speaks in names and keys; a name
// it gets wrong is answered with the ones there are. Read as the caller (RLS
// decides), each once a call.
import { allRows, ApiError, row, rows, type Db, type Row } from "./base.ts";

export interface Person { id: string; full_name: string; email: string; app_role: string; active: boolean }
export interface Project {
  id: string; key: string; name: string; description: string; visibility: string; lead_id: string | null; archived_at: string | null
  disabled_features: string[]; restricted_workflow: boolean; test_types: string[]; test_levels: string[]; test_environments: string[]
}
export interface IssueType { id: string; name: string; level: "epic" | "standard" | "subtask"; archived: boolean }
export interface Status { id: string; project_id: string; name: string; category: string; position: number }
export interface Cycle { id: string; project_id: string; number: number; name: string; goal: string; state: string; start_date: string; end_date: string }
export interface Release { id: string; project_id: string; name: string; status: string; start_date: string | null; release_date: string; released_at: string | null }
export interface Field { id: string; project_id: string; name: string; kind: string; options: string[]; issue_type_ids: string[] | null; required: boolean; position: number }

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The one of these with that name, or a refusal that lists what there is. */
export function pick<T>(items: T[], nameOf: (x: T) => string, wanted: string, what: string): T {
  const found = items.filter((x) => same(nameOf(x), wanted));
  if (found.length === 1) return found[0];
  if (found.length > 1) throw new ApiError(400, `There is more than one ${what} called ${wanted}.`);
  const options = items.slice(0, 40).map(nameOf).join(", ");
  throw new ApiError(400, `There's no ${what} ${wanted}. ${options ? `There is: ${options}.` : "There are none."}`);
}

export class Directory {
  private kept = new Map<string, Promise<unknown>>();
  constructor(readonly db: Db, readonly meId: string) {}

  private once<T>(key: string, load: () => Promise<T>): Promise<T> {
    if (!this.kept.has(key)) this.kept.set(key, load());
    return this.kept.get(key) as Promise<T>;
  }

  people = () => this.once("people", () => allRows<Person>(() => this.db.from("profiles").select("id, full_name, email, app_role, active")));
  types = () => this.once("types", () => rows<IssueType>(this.db.from("issue_types").select("id, name, level, archived").order("name")));
  projects = () => this.once("projects", () => rows<Project>(this.db.from("projects")
    .select("id, key, name, description, visibility, lead_id, archived_at, disabled_features, restricted_workflow, test_types, test_levels, test_environments")
    .order("key")));
  statuses = () => this.once("statuses", () => allRows<Status>(() => this.db.from("project_statuses").select("id, project_id, name, category, position")));
  fields = () => this.once("fields", () => allRows<Field>(() =>
    this.db.from("fields").select("id, project_id, name, kind, options, issue_type_ids, required, position")));
  releases = () => this.once("releases", () => allRows<Release>(() =>
    this.db.from("releases").select("id, project_id, name, status, start_date, release_date, released_at")));
  /** Every cycle, moved on to today first, as the app does before reading them. */
  cycles = () => this.once("cycles", async () => {
    const { error } = await this.db.rpc("cycles_sync_all");
    if (error) throw new Error(error.message);
    return allRows<Cycle>(() => this.db.from("cycles").select("id, project_id, number, name, goal, state, start_date, end_date"));
  });

  async statusesOf(projectId: string) {
    return (await this.statuses()).filter((s) => s.project_id === projectId).sort((a, b) => a.position - b.position);
  }

  async me() {
    return (await this.people()).find((p) => p.id === this.meId)!;
  }

  /** Someone by "me", email, full name, or a part of the name only they have. */
  async person(wanted: string): Promise<Person> {
    if (same(wanted, "me")) return this.me();
    const people = (await this.people()).filter((p) => p.active);
    const exact = people.filter((p) => same(p.email, wanted) || same(p.full_name, wanted));
    const found = exact.length ? exact : people.filter((p) => ` ${p.full_name.toLowerCase()}`.includes(` ${wanted.trim().toLowerCase()}`));
    if (found.length === 1) return found[0];
    if (found.length) throw new ApiError(400, `${wanted} could be ${found.map((p) => `${p.full_name} (${p.email})`).join(" or ")}. Say which, by email.`);
    throw new ApiError(400, `There's nobody called ${wanted}. People: ${people.map((p) => p.full_name).join(", ")}.`);
  }

  async personName(id: unknown): Promise<string | null> {
    return id ? (await this.people()).find((p) => p.id === id)?.full_name ?? null : null;
  }

  async project(wanted: string): Promise<Project> {
    const projects = await this.projects();
    const p = projects.find((x) => same(x.key, wanted)) ?? projects.find((x) => same(x.name, wanted));
    if (!p) throw new ApiError(404, `There's no project ${wanted} you can see. Projects: ${projects.map((x) => `${x.key} (${x.name})`).join(", ") || "none"}.`);
    return p;
  }

  /** An issue by its key, with these columns. */
  async issue(key: string, columns = "id, key, title, project_id, type_id"): Promise<Row> {
    const k = key.trim().toUpperCase();
    const found = await row(this.db.from("issues").select(columns).eq("key", k).maybeSingle());
    // An issue in a project you can't see doesn't exist here, as in the app.
    if (!found || !(await this.projects()).some((p) => p.id === found.project_id)) throw new ApiError(404, `There's no issue ${k} you can see.`);
    return found;
  }

  /** Keys and titles of issues by id. */
  async issueNames(ids: unknown[]): Promise<Map<string, { key: string; title: string }>> {
    const wanted = [...new Set(ids.filter((x): x is string => typeof x === "string"))];
    const out = new Map<string, { key: string; title: string }>();
    for (let i = 0; i < wanted.length; i += 150) {
      for (const r of await rows<{ id: string; key: string; title: string }>(
        this.db.from("issues").select("id, key, title").in("id", wanted.slice(i, i + 150)))) out.set(r.id, { key: r.key, title: r.title });
    }
    return out;
  }

  async release(project: Project, wanted: string): Promise<Release> {
    return pick((await this.releases()).filter((r) => r.project_id === project.id), (r) => r.name, wanted, "release");
  }

  /** A cycle by "current", "upcoming" (or "next"), its number or its name. */
  async cycle(project: Project, wanted: string): Promise<Cycle> {
    const cycles = (await this.cycles()).filter((c) => c.project_id === project.id).sort((a, b) => b.number - a.number);
    const w = wanted.trim().toLowerCase().replace(/^(current|upcoming|next) cycle$/, "$1");
    const state = w === "current" ? "current" : w === "upcoming" || w === "next" ? "upcoming" : null;
    const found = state ? cycles.find((c) => c.state === state) : /^\d+$/.test(w) ? cycles.find((c) => c.number === Number(w)) : undefined;
    if (found) return found;
    if (state) throw new ApiError(400, `${project.key} has no ${state} cycle.${project.disabled_features.includes("cycles") ? " Its cycles are turned off." : ""}`);
    return pick(cycles, (c) => c.name, wanted, "cycle");
  }
}
