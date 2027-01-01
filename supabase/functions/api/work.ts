// Projects, issues, releases, cycles and saved filters, for the person an app
// acts for. Every read and write is theirs (their own session), so the
// database's rules hold as they do in the app: roles, triage, the workflow,
// owners, history in their name, notifications. Nothing here decides access.
import { allRows, ApiError, changed, day, each, flag, list, names, need, row, rows, text, today, whole, type Args, type Db, type Row } from "./base.ts";
import { pick, type Directory, type Field, type IssueType, type Project } from "./directory.ts";
import { applyQuery, dateBounds, numberBounds, SORTS, type IssueQuery } from "./filter.ts";
import { htmlToMarkdown, markdownToHtml } from "./markdown.ts";

export const PRIORITIES = ["highest", "high", "medium", "low", "lowest"];
export const PLACES = ["triage", "worklog", "board", "cycle"];
const CATEGORIES = ["todo", "in_progress", "done"];
const FEATURES = ["board", "cycles", "timeline", "calendar", "releases", "docs", "development", "tests"];

const COLUMNS = "id, project_id, number, key, type_id, status_id, title, priority, assignee_id, coassignee_ids, reporter_id, parent_id, epic_id, " +
  "place, cycle_id, release_id, story_points, start_date, due_date, labels, rank, custom, resolved_at, created_at, updated_at, flag_reason, " +
  "active_since, status_since";

/** How a link reads from the issue it starts at, and from the other end. */
const LINKS: Record<string, [outward: string, inward: string]> = {
  blocks: ["blocks", "is blocked by"],
  relates: ["relates to", "relates to"],
  duplicates: ["duplicates", "is duplicated by"],
  clones: ["clones", "is cloned by"],
};
export const LINK_WORDS = [...new Set(Object.values(LINKS).flat())];

// What the app calls the columns whose old names it keeps.
const SHOWN: Record<string, string> = { assignee: "owner", coassignees: "assignees", story_points: "effort", points: "effort", parent: "parent" };
const LIST_KEYS: Record<string, string> = { owner: "assignee", assignees: "coassignees", effort: "points" };
export const GROUPS = ["type", "status", "owner", "assignees", "priority", "cycle", "release", "epic", "effort", "project", "reporter", "labels"];
export const LIST_COLUMNS = ["project", "status", "statusAge", "age", "owner", "assignees", "reporter", "priority", "effort", "epic", "parent", "place",
  "cycle", "release", "labels", "flag", "start", "due", "created", "updated", "resolved"];

const oneOf = (v: unknown, field: string, allowed: string[]) => {
  const s = need(v, field).toLowerCase();
  if (!allowed.includes(s)) throw new ApiError(400, `${field} must be one of ${allowed.join(", ")}.`);
  return s;
};

export class WorkOps {
  constructor(private db: Db, private dir: Directory, private link: (path: string) => string | null) {}

  // ---------------------------------------------------------------------------
  // Finding your way
  // ---------------------------------------------------------------------------

  /** Mirror of role_in_project, for you. */
  private async roles() {
    const me = await this.dir.me();
    const mine = await rows<{ project_id: string; role: string }>(this.db.from("project_members").select("project_id, role").eq("profile_id", me.id));
    return (p: Project) => {
      if (me.app_role === "admin") return "admin";
      const role = mine.find((m) => m.project_id === p.id)?.role;
      return p.archived_at || !role ? "viewer" : role;
    };
  }

  private featuresOf = (p: Project) => FEATURES.filter((f) => !p.disabled_features.includes(f));

  async get_workspace() {
    const [me, people, projects, types, roleOf] = await Promise.all([
      this.dir.me(), this.dir.people(), this.dir.projects(), this.dir.types(), this.roles(),
    ]);
    return {
      you: { name: me.full_name, email: me.email },
      today: today(),
      projects: projects.map((p) => ({
        key: p.key, name: p.name, your_role: roleOf(p), features: this.featuresOf(p), ...(p.archived_at ? { archived: true } : {}),
      })),
      issue_types: types.filter((t) => !t.archived).map((t) => ({ name: t.name, level: t.level })),
      priorities: PRIORITIES,
      people: people.filter((p) => p.active).map((p) => ({ name: p.full_name, email: p.email })),
    };
  }

  async get_project(args: Args) {
    const p = await this.dir.project(need(args.project, "project"));
    const [roleOf, statuses, cycles, releases, fields, types, members, epicRows, docs] = await Promise.all([
      this.roles(), this.dir.statusesOf(p.id), this.dir.cycles(), this.dir.releases(), this.dir.fields(), this.dir.types(),
      rows<{ profile_id: string; role: string }>(this.db.from("project_members").select("profile_id, role").eq("project_id", p.id)),
      this.epicsOf(p.id),
      rows(this.db.from("documents").select("title, url, doc_type").eq("project_id", p.id).order("created_at", { ascending: false }).limit(50)),
    ]);
    const people = await this.dir.people();
    const cycle = (c: (typeof cycles)[number]) => ({ name: c.name, number: c.number, state: c.state, goal: c.goal || null, start: c.start_date, end: c.end_date });
    const own = cycles.filter((c) => c.project_id === p.id).sort((a, b) => b.number - a.number);
    return {
      key: p.key, name: p.name, description: p.description, your_role: roleOf(p), lead: await this.dir.personName(p.lead_id),
      ...(p.archived_at ? { archived: true } : {}),
      url: this.link(`/projects/${p.key}`),
      features: this.featuresOf(p),
      statuses: statuses.map((s) => ({ name: s.name, category: s.category })),
      restricted_workflow: p.restricted_workflow,
      cycles: { open: own.filter((c) => c.state !== "past").map(cycle), recent: own.filter((c) => c.state === "past").slice(0, 3).map(cycle) },
      releases: releases.filter((r) => r.project_id === p.id && r.status === "unreleased").map((r) => ({ name: r.name, release_date: r.release_date })),
      open_epics: epicRows,
      fields: fields.filter((f) => f.project_id === p.id).sort((a, b) => a.position - b.position).map((f) => ({
        name: f.name, kind: f.kind, ...(f.options.length ? { options: f.options } : {}), required: f.required,
        ...(f.issue_type_ids ? { only_for: types.filter((t) => f.issue_type_ids!.includes(t.id)).map((t) => t.name) } : {}),
      })),
      members: members.map((m) => ({ name: people.find((x) => x.id === m.profile_id && x.active)?.full_name, role: m.role })).filter((m) => m.name),
      docs: docs.map((d) => ({ title: d.title, url: d.url, type: d.doc_type })),
      tests: { types: p.test_types, levels: p.test_levels, environments: p.test_environments },
    };
  }

  private async epicsOf(projectId: string) {
    const epicTypes = (await this.dir.types()).filter((t) => t.level === "epic").map((t) => t.id);
    if (!epicTypes.length) return [];
    const found = await rows(this.db.from("issues").select("key, title").eq("project_id", projectId).in("type_id", epicTypes)
      .is("resolved_at", null).order("rank").limit(200));
    return found.map((e) => ({ key: e.key, title: e.title }));
  }

  // ---------------------------------------------------------------------------
  // Reading issues
  // ---------------------------------------------------------------------------

  /** Issues as an app reads them: names, not ids. */
  private async out(found: Row[]) {
    const [projects, types, statuses, people, named] = await Promise.all([
      this.dir.projects(), this.dir.types(), this.dir.statuses(), this.dir.people(),
      this.dir.issueNames(found.flatMap((i) => [i.parent_id, i.epic_id])),
    ]);
    const cycles = found.some((i) => i.cycle_id) ? await this.dir.cycles() : [];
    const releases = found.some((i) => i.release_id) ? await this.dir.releases() : [];
    const who = (id: unknown) => people.find((p) => p.id === id)?.full_name ?? null;
    return found.map((i) => {
      const type = types.find((t) => t.id === i.type_id);
      const waits = !i.resolved_at && (i.place === "triage" || i.place === "worklog");
      return {
        key: i.key,
        title: i.title,
        project: projects.find((p) => p.id === i.project_id)?.key ?? null,
        type: type?.name ?? null,
        // In Triage or the Worklog, open work has no status: where it waits stands for it.
        status: waits ? (i.place === "triage" ? "Triage" : "Worklog") : statuses.find((s) => s.id === i.status_id)?.name ?? null,
        closed: !!i.resolved_at,
        place: i.place,
        cycle: cycles.find((c) => c.id === i.cycle_id)?.name ?? null,
        priority: i.priority,
        owner: who(i.assignee_id),
        assignees: ((i.coassignee_ids ?? []) as string[]).map(who).filter(Boolean),
        epic: named.get(i.epic_id as string) ?? null,
        ...(type?.level === "subtask" ? { parent: named.get(i.parent_id as string) ?? null } : {}),
        release: releases.find((r) => r.id === i.release_id)?.name ?? null,
        effort: i.story_points,
        labels: i.labels,
        start_date: i.start_date,
        due_date: i.due_date,
        flag: i.flag_reason,
        created_at: i.created_at,
        updated_at: i.updated_at,
        url: this.link(`/browse/${i.key}`),
      };
    });
  }

  private async epicIds(keys: string[], field: string) {
    const out: string[] = [];
    for (const k of keys) out.push(k.toLowerCase() === "none" && field === "epics" ? "none" : (await this.dir.issue(k)).id as string);
    return out;
  }

  /** The filter an app asks for, in the form a saved filter keeps. */
  private async queryFrom(args: Args): Promise<IssueQuery> {
    const q: IssueQuery = {};
    // An empty list says "any": it takes a saved filter's own out of a search.
    const put = (k: string, ids: string[], given?: unknown) => {
      if (ids.length || Array.isArray(given)) q[k] = [...new Set(ids)];
    };
    const projects: Project[] = [];
    for (const p of names(args.projects ?? args.project, "projects")) projects.push(await this.dir.project(p));
    put("projects", projects.map((p) => p.id), args.projects);
    const inScope = (x: { project_id: string }) => !projects.length || projects.some((p) => p.id === x.project_id);
    /** Every one of that name: each project has its own. */
    const named = <T extends { id: string; name: string }>(items: T[], wanted: string[], what: string) => wanted.flatMap((w) => {
      if (w.toLowerCase() === "none") return ["none"];
      const ids = items.filter((x) => x.name.toLowerCase() === w.toLowerCase()).map((x) => x.id);
      if (!ids.length) pick(items, (x) => x.name, w, what);
      return ids;
    });

    const types = await this.dir.types();
    put("types", names(args.types, "types").map((t) => pick(types, (x) => x.name, t, "issue type").id), args.types);
    const statuses = names(args.statuses, "statuses");
    if (statuses.some((s) => /^(triage|worklog)$/i.test(s))) throw new ApiError(400, "Triage and the Worklog are places, not statuses: use places.");
    put("statuses", statuses.length ? named((await this.dir.statuses()).filter(inScope), statuses, "status") : [], args.statuses);
    put("categories", names(args.status_categories, "status_categories").map((c) => oneOf(c, "status_categories", CATEGORIES)), args.status_categories);

    for (const [arg, key] of [["owners", "assignees"], ["assignees", "coassignees"], ["involved", "involved"], ["reporters", "reporters"]] as const) {
      const ids: string[] = [];
      for (const w of names(args[arg], arg)) {
        const lower = w.toLowerCase();
        // "me" stays "me": a shared filter means whoever opens it.
        ids.push(lower === "me" || (lower === "none" && arg !== "involved") ? lower : (await this.dir.person(w)).id);
      }
      put(key, ids, args[arg]);
    }
    put("priorities", names(args.priorities, "priorities").map((p) => oneOf(p, "priorities", PRIORITIES)), args.priorities);
    put("places", names(args.places, "places").map((p) => oneOf(p, "places", PLACES)), args.places);

    const cycles: string[] = [];
    for (const w of names(args.cycles, "cycles")) {
      const lower = w.toLowerCase().replace(/ cycle$/, "");
      if (["current", "upcoming", "none"].includes(lower)) cycles.push(lower);
      else if (projects.length === 1) cycles.push((await this.dir.cycle(projects[0], w)).id);
      else cycles.push(...named((await this.dir.cycles()).filter(inScope), [w], "cycle"));
    }
    put("cycles", cycles, args.cycles);
    if (args.releases !== undefined) put("releases", named((await this.dir.releases()).filter(inScope), names(args.releases, "releases"), "release"), args.releases);
    put("epics", await this.epicIds(names(args.epics, "epics"), "epics"), args.epics);
    put("parents", await this.epicIds(names(args.parents, "parents"), "parents"), args.parents);
    put("labels", names(args.labels, "labels").map((l) => l.trim().toLowerCase().replace(/\s+/g, "-")), args.labels);

    const words = text(args.text, "text", 500)?.trim();
    if (words) q.text = words;
    if (args.state !== undefined) {
      const state = oneOf(args.state, "state", ["open", "closed", "any"]);
      q.resolution = state === "open" ? "unresolved" : state === "closed" ? "resolved" : "any";
    }
    for (const k of ["created", "updated", "resolved", "start", "due"]) {
      const spec = text(args[k], k, 40)?.trim();
      if (!spec) continue;
      if (!dateBounds(spec, today())) {
        throw new ApiError(400, `${k} must be today, week, month, overdue, none, 30d (the last 30 days) or a range like 2026-01-01..2026-01-31.`);
      }
      q[k] = spec;
    }
    for (const [arg, key] of [["effort", "points"], ["age_days", "age"], ["status_age_days", "statusAge"]] as const) {
      const spec = args[arg] === undefined ? undefined : typeof args[arg] === "number" ? `${args[arg]}..${args[arg]}` : text(args[arg], arg, 40)?.trim();
      if (!spec) continue;
      if (!numberBounds(spec)) throw new ApiError(400, `${arg} must be a range like 3..8, 5.. or ..2, or none.`);
      q[key] = spec;
    }
    const flagged = flag(args.flagged, "flagged");
    if (flagged !== undefined) q.flagged = flagged ? "yes" : "no";

    if (args.fields !== undefined && args.fields !== null) {
      const fields = (await this.dir.fields()).filter(inScope);
      for (const [name, value] of Object.entries(args.fields as Row)) {
        const matching = fields.filter((f) => f.name.toLowerCase() === name.trim().toLowerCase());
        if (matching.length !== 1) pick(matching.length ? matching : fields, (f) => f.name, name, "field");
        const f = matching[0];
        const wanted = typeof value === "boolean" ? [value ? "yes" : "no"] : names(typeof value === "number" ? `${value}..${value}` : value, name);
        const values: string[] = [];
        for (const v of wanted) {
          if (v.toLowerCase() === "none") values.push("__none");
          else if (f.kind === "user") values.push(v.toLowerCase() === "me" ? "me" : (await this.dir.person(v)).id);
          else if (f.kind === "select" || f.kind === "multi_select") values.push(pick(f.options, (o) => o, v, `option of ${f.name}`));
          else values.push(v);
        }
        put(`cf.${f.id}`, values);
      }
    }
    if (args.sort !== undefined) q.sort = oneOf(args.sort, "sort", SORTS);
    return q;
  }

  async search_issues(args: Args) {
    const saved = args.saved_filter ? await this.filter(need(args.saved_filter, "saved_filter")) : null;
    const query: Row = { ...((saved?.query ?? {}) as Row), ...(await this.queryFrom(args)) };
    const [types, statuses, fields] = await Promise.all([this.dir.types(), this.dir.statuses(), this.dir.fields()]);
    const cycles = Array.isArray(query.cycles) || Array.isArray(query.places) ? await this.dir.cycles() : [];
    const limit = Math.max(whole(args.limit, 25, 100), 1);
    const offset = whole(args.offset, 0, 100_000);
    const { data, error, count } = await applyQuery(this.db.from("issues").select(COLUMNS, { count: "exact" }), query, {
      me: this.dir.meId, statuses, fields, today: today(),
      currentCycleIds: cycles.filter((c) => c.state === "current").map((c) => c.id),
      upcomingCycleIds: cycles.filter((c) => c.state === "upcoming").map((c) => c.id),
      epicTypeIds: types.filter((t) => t.level === "epic").map((t) => t.id),
      // Ties in the order asked for don't jump between pages.
    }).order("id").range(offset, offset + limit - 1);
    if (error) return Promise.reject(new ApiError(400, `That search didn't work: ${error.message}`));
    const issues = await this.out((data ?? []) as Row[]);
    const total = count ?? issues.length;
    return { total, count: issues.length, ...(offset + issues.length < total ? { next_offset: offset + issues.length } : {}), issues };
  }

  /** An issue in full; `base` is what the test tools read of it (description, comments, fields, test cases). */
  async get_issue(args: Args, base: Row) {
    const issue = await this.dir.issue(need(args.key, "key"), `${COLUMNS}, created_by`);
    const [out, reporter, children, links, webLinks, files, development, history] = await Promise.all([
      this.out([issue]),
      this.dir.personName(issue.reporter_id),
      rows(this.db.from("issues").select(COLUMNS).eq("parent_id", issue.id).order("rank").limit(200)).then((c) => this.out(c)),
      rows<{ source_id: string; target_id: string; kind: string }>(this.db.from("issue_links").select("source_id, target_id, kind")
        .or(`source_id.eq.${issue.id},target_id.eq.${issue.id}`)),
      rows(this.db.from("issue_web_links").select("url, title").eq("issue_id", issue.id).order("created_at")),
      rows(this.db.from("attachments").select("file_name, mime_type, size_bytes").eq("issue_id", issue.id).order("created_at")),
      rows(this.db.from("issue_dev_links").select("kind, title, url, state").eq("issue_id", issue.id).order("happened_at", { ascending: false }).limit(30)),
      args.include_history === true
        ? rows(this.db.from("issue_events").select("actor_id, field, from_value, to_value, created_at").eq("issue_id", issue.id)
          .order("created_at", { ascending: false }).limit(100))
        : null,
    ]);
    const others = await this.dir.issueNames(links.flatMap((l) => [l.source_id, l.target_id]));
    const people = await this.dir.people();
    return {
      ...base,
      ...out[0],
      reporter,
      resolved_at: issue.resolved_at,
      children: children.map((c) => ({ key: c.key, title: c.title, type: c.type, status: c.status, closed: c.closed, owner: c.owner, effort: c.effort })),
      links: links.map((l) => {
        const outward = l.source_id === issue.id;
        return { kind: LINKS[l.kind]?.[outward ? 0 : 1] ?? l.kind, issue: others.get(outward ? l.target_id : l.source_id) ?? null };
      }).filter((l) => l.issue),
      web_links: webLinks.map((l) => ({ title: l.title, url: l.url })),
      attachments: files.map((f) => ({ name: f.file_name, type: f.mime_type, bytes: f.size_bytes })),
      development: development.map((d) => ({ kind: d.kind, title: d.title, state: d.state, url: d.url })),
      ...(history ? {
        history: history.map((h) => ({
          at: h.created_at, by: people.find((p) => p.id === h.actor_id)?.full_name ?? null, field: SHOWN[h.field as string] ?? String(h.field).replace(/^custom:/, ""),
          from: h.field === "description" ? null : h.from_value, to: h.field === "description" ? null : h.to_value,
        })),
      } : {}),
    };
  }

  // ---------------------------------------------------------------------------
  // Writing issues
  // ---------------------------------------------------------------------------

  private async html(markdown: string) {
    return markdownToHtml(markdown, (await this.dir.people()).filter((p) => p.active));
  }

  /** Where an issue is asked to go: a place, or a cycle by name. */
  private async target(project: Project, to: string) {
    const w = to.trim().toLowerCase();
    if (w === "triage" || w === "worklog" || w === "board") return { place: w, cycle_id: null };
    return { place: "cycle", cycle_id: (await this.dir.cycle(project, w === "cycle" ? "current" : to)).id };
  }

  private async customFrom(given: unknown, project: Project, before: Row): Promise<Row> {
    if (!given || typeof given !== "object" || Array.isArray(given)) throw new ApiError(400, "fields must be an object of field names and values.");
    const fields: Field[] = (await this.dir.fields()).filter((f) => f.project_id === project.id);
    const out = { ...before };
    for (const [name, value] of Object.entries(given as Row)) {
      const f = pick(fields, (x) => x.name, name, `field in ${project.key} called`);
      if (value === null || value === "") delete out[f.id];
      else if (f.kind === "user") out[f.id] = (await this.dir.person(need(value, name))).id;
      else if (f.kind === "select") out[f.id] = pick(f.options, (o) => o, need(value, name), `option of ${f.name}`);
      else if (f.kind === "multi_select") out[f.id] = names(value, name).map((v) => pick(f.options, (o) => o, v, `option of ${f.name}`));
      else if (f.kind === "date") out[f.id] = day(value, name);
      else out[f.id] = value;
    }
    return out;
  }

  /** An issue's changes as columns. `before` is the issue as it is, or null for a new one. */
  private async patchFrom(item: Row, project: Project, before: Row | null): Promise<Row> {
    const patch: Row = {};
    if (item.title !== undefined) patch.title = need(item.title, "title");
    if (item.description !== undefined) patch.description = await this.html(text(item.description, "description", 100_000) ?? "");
    if (item.type !== undefined) patch.type_id = pick((await this.dir.types()).filter((t) => !t.archived), (t) => t.name, need(item.type, "type"), "issue type").id;
    if (item.status !== undefined) {
      const wanted = need(item.status, "status");
      if (/^(triage|worklog)$/i.test(wanted)) throw new ApiError(400, "Triage and the Worklog are places, not statuses: use move_issues.");
      patch.status_id = pick(await this.dir.statusesOf(project.id), (s) => s.name, wanted, "status").id;
    }
    if (item.priority !== undefined) patch.priority = oneOf(item.priority, "priority", PRIORITIES);
    if (item.owner !== undefined) patch.assignee_id = item.owner === null ? null : (await this.dir.person(need(item.owner, "owner"))).id;
    if (item.reporter !== undefined) patch.reporter_id = item.reporter === null ? null : (await this.dir.person(need(item.reporter, "reporter"))).id;
    if (item.assignees !== undefined) {
      const ids: string[] = [];
      for (const n of names(item.assignees, "assignees")) ids.push((await this.dir.person(n)).id);
      patch.coassignee_ids = ids;
    }
    if (item.parent !== undefined) patch.parent_id = item.parent === null ? null : (await this.dir.issue(need(item.parent, "parent"))).id;
    if (item.release !== undefined) patch.release_id = item.release === null ? null : (await this.dir.release(project, need(item.release, "release"))).id;
    if (item.effort !== undefined) {
      if (item.effort !== null && typeof item.effort !== "number") throw new ApiError(400, "effort must be a number, or null for none.");
      patch.story_points = item.effort;
    }
    if (item.start_date !== undefined) patch.start_date = day(item.start_date, "start_date");
    if (item.due_date !== undefined) patch.due_date = day(item.due_date, "due_date");
    if (item.labels !== undefined || item.add_labels !== undefined || item.remove_labels !== undefined) {
      const tidy = (v: unknown, f: string) => names(v, f).map((l) => l.trim().toLowerCase().replace(/\s+/g, "-"));
      const gone = tidy(item.remove_labels, "remove_labels");
      const start = item.labels !== undefined ? tidy(item.labels, "labels") : ((before?.labels ?? []) as string[]);
      patch.labels = [...new Set([...start, ...tidy(item.add_labels, "add_labels")])].filter((l) => !gone.includes(l));
    }
    if (item.flag !== undefined) {
      if (!before) throw new ApiError(400, "Flag an issue once it's made, with update_issues.");
      patch.flag_reason = item.flag === null ? null : need(item.flag, "flag");
    }
    if (item.fields !== undefined && item.fields !== null) patch.custom = await this.customFrom(item.fields, project, (before?.custom ?? {}) as Row);
    return patch;
  }

  private defaultType(types: IssueType[], sub: boolean) {
    const fits = types.filter((t) => !t.archived && t.level === (sub ? "subtask" : "standard"));
    return fits.find((t) => t.name === "Task") ?? fits[0];
  }

  async create_issues(args: Args) {
    const project = await this.dir.project(need(args.project, "project"));
    const types = await this.dir.types();
    const items = list(args.issues, "issues");
    const made = new Map<number, string>();
    const { done, errors } = await each(items, 50, "issues", (i) => text(i.title, "title", 500), async (item, index) => {
      const title = need(item.title, "title");
      // "#1" is the first issue of this same call: an epic, then its stories.
      const earlier = typeof item.parent === "string" ? /^#(\d+)$/.exec(item.parent.trim()) : null;
      if (earlier && !made.has(Number(earlier[1]) - 1)) throw new ApiError(400, `Its parent, item ${item.parent}, wasn't made before it.`);
      const patch = await this.patchFrom({ ...item, title, ...(earlier ? { parent: made.get(Number(earlier[1]) - 1) } : {}) }, project, null);
      if (!patch.type_id) {
        const parent = patch.parent_id ? await this.dir.issue(earlier ? made.get(Number(earlier[1]) - 1)! : String(item.parent)) : null;
        const type = this.defaultType(types, !!parent && types.find((t) => t.id === parent.type_id)?.level === "standard");
        if (!type) throw new ApiError(400, "Say which type it is.");
        patch.type_id = type.id;
      }
      if (item.place !== undefined && item.place !== null) Object.assign(patch, await this.target(project, need(item.place, "place")));
      const issue = await row(this.db.from("issues").insert({ project_id: project.id, ...patch }).select(COLUMNS).single());
      made.set(index, issue!.key as string);
      return issue!;
    });
    return { created: (await this.out(done)).map(brief), errors };
  }

  async update_issues(args: Args) {
    const { done, errors } = await each(list(args.issues, "issues"), 50, "issues", (i) => text(i.key, "key", 50), async (item) => {
      const before = await this.dir.issue(need(item.key, "key"), COLUMNS);
      const project = (await this.dir.projects()).find((p) => p.id === before.project_id)!;
      const patch = await this.patchFrom(item, project, before);
      if (!Object.keys(patch).length) throw new ApiError(400, "Say what to change.");
      return this.write(before, patch);
    });
    return { updated: (await this.out(done)).map(brief), errors };
  }

  private async write(before: Row, patch: Row) {
    const after = await row(this.db.from("issues").update(patch).eq("id", before.id).select(COLUMNS).maybeSingle());
    if (!after) throw new ApiError(403, `You don't have permission to change ${before.key}.`);
    return after;
  }

  /** Ranks that put `n` issues together: beside an issue, or first or last in the project. */
  private async ranks(projectId: string, moving: string[], where: { before?: Row; after?: Row; position?: string }, again = true): Promise<number[]> {
    const n = moving.length;
    const others = () => this.db.from("issues").select("id, rank").eq("project_id", projectId).not("id", "in", `(${moving.join(",")})`);
    const edge = async (q: ReturnType<typeof others>, ascending: boolean) =>
      (await rows<{ rank: number }>(q.order("rank", { ascending }).limit(1)))[0]?.rank ?? null;
    let lo: number | null = null;
    let hi: number | null = null;
    if (where.before) {
      hi = where.before.rank as number;
      lo = await edge(others().lt("rank", hi), false);
    } else if (where.after) {
      lo = where.after.rank as number;
      hi = await edge(others().gt("rank", lo), true);
    } else if (where.position === "top") hi = await edge(others(), true);
    else lo = await edge(others(), false);
    if (lo !== null && hi !== null) {
      if (hi - lo > 1e-6 * (n + 1)) return moving.map((_, k) => lo! + ((hi! - lo!) * (k + 1)) / (n + 1));
      if (!again) throw new Error("ranks are too close even after a rerank");
      const { error } = await this.db.rpc("project_rerank", { p_project: projectId });
      if (error) throw new ApiError(403, error.message);
      const anchor = (where.before ?? where.after)!;
      const fresh = await row(this.db.from("issues").select("id, rank").eq("id", anchor.id).single());
      return this.ranks(projectId, moving, where.before ? { before: fresh! } : { after: fresh! }, false);
    }
    return moving.map((_, k) => (lo !== null ? lo + 1024 * (k + 1) : (hi ?? 1024 * (n + 1)) - 1024 * (n - k)));
  }

  async move_issues(args: Args) {
    const keys = [...new Set(names(args.issues, "issues").map((k) => k.trim().toUpperCase()))];
    if (!keys.length || keys.length > 50) throw new ApiError(400, "Give 1 to 50 issues.");
    const position = args.position === undefined ? undefined : oneOf(args.position, "position", ["top", "bottom"]);
    const ways = [args.before, args.after, position].filter((x) => x !== undefined && x !== null);
    if (ways.length > 1) throw new ApiError(400, "Give only one of before, after and position.");
    if (!ways.length && !args.to && !args.status) throw new ApiError(400, "Say where to move them (to), their status, or their order (before, after, position).");
    const moving: Row[] = [];
    for (const k of keys) moving.push(await this.dir.issue(k, COLUMNS));
    const projectIds = [...new Set(moving.map((i) => i.project_id as string))];
    if (projectIds.length > 1) throw new ApiError(400, "Move one project's issues a call.");
    const project = (await this.dir.projects()).find((p) => p.id === projectIds[0])!;

    const patch = await this.patchFrom({ ...(args.owner !== undefined ? { owner: args.owner } : {}), ...(args.status !== undefined ? { status: args.status } : {}) }, project, moving[0]);
    if (args.to) Object.assign(patch, await this.target(project, need(args.to, "to")));
    let ranks: number[] | null = null;
    if (ways.length) {
      const anchorKey = args.before ?? args.after;
      const anchor = anchorKey ? await this.dir.issue(need(anchorKey, args.before ? "before" : "after"), "id, key, rank, project_id") : null;
      if (anchor && anchor.project_id !== project.id) throw new ApiError(400, `${anchor.key} is in another project.`);
      if (anchor && moving.some((i) => i.id === anchor.id)) throw new ApiError(400, `${anchor.key} is one of the issues being moved.`);
      ranks = await this.ranks(project.id, moving.map((i) => i.id as string), anchor ? (args.before ? { before: anchor } : { after: anchor }) : { position });
    }
    const { done, errors } = await each(moving, 50, "issues", (i) => i.key as string, (i, n) =>
      this.write(i, { ...patch, ...(ranks ? { rank: ranks[n] } : {}) }));
    return { moved: (await this.out(done)).map(brief), errors };
  }

  async add_comment(args: Args) {
    const issue = await this.dir.issue(need(args.issue, "issue"));
    const words = text(args.text, "text", 20_000)?.trim();
    if (!words) throw new ApiError(400, "text is required.");
    const c = await row(this.db.from("comments").insert({ issue_id: issue.id, body: await this.html(words), ...(args.reply_to ? { parent_id: need(args.reply_to, "reply_to") } : {}) })
      .select("id, created_at").single());
    return { issue: issue.key, comment: c!.id, at: c!.created_at, url: this.link(`/browse/${issue.key}`) };
  }

  async link_issues(args: Args) {
    const { done, errors } = await each(list(args.links, "links"), 50, "links", (l) => `${l.from} ${l.kind} ${l.to}`, async (l) => {
      const words = oneOf(l.kind, "kind", LINK_WORDS);
      const [kind, pair] = Object.entries(LINKS).find(([, p]) => p.includes(words))!;
      const [from, to] = [await this.dir.issue(need(l.from, "from")), await this.dir.issue(need(l.to, "to"))];
      if (from.id === to.id) throw new ApiError(400, "An issue isn't linked to itself.");
      const [source, target] = words === pair[0] ? [from, to] : [to, from];
      if (l.remove === true) {
        // "relates to" reads the same from either end.
        const ends = kind === "relates" ? [[source, target], [target, source]] : [[source, target]];
        let gone = 0;
        for (const [a, b] of ends) {
          gone += (await rows(this.db.from("issue_links").delete().eq("source_id", a.id).eq("target_id", b.id).eq("kind", kind).select("id"))).length;
        }
        if (!gone) throw new ApiError(404, "There's no such link, or you may not remove it.");
      } else await row(this.db.from("issue_links").insert({ source_id: source.id, target_id: target.id, kind }).select("id").single());
      return `${from.key} ${words} ${to.key}${l.remove === true ? " (removed)" : ""}`;
    });
    return { links: done, errors };
  }

  // ---------------------------------------------------------------------------
  // Releases and cycles
  // ---------------------------------------------------------------------------

  async list_releases(args: Args) {
    const project = await this.dir.project(need(args.project, "project"));
    const status = args.status === undefined ? null : oneOf(args.status, "status", ["unreleased", "released", "archived"]);
    const found = (await this.dir.releases()).filter((r) => r.project_id === project.id && (!status || r.status === status))
      .sort((a, b) => a.release_date.localeCompare(b.release_date));
    const issues = await allRows<{ release_id: string; resolved_at: string | null }>(() =>
      this.db.from("issues").select("id, release_id, resolved_at").eq("project_id", project.id).not("release_id", "is", null));
    return {
      project: project.key,
      releases: found.map((r) => {
        const own = issues.filter((i) => i.release_id === r.id);
        return { name: r.name, status: r.status, start_date: r.start_date, release_date: r.release_date, released_at: r.released_at,
          issues: own.length, closed: own.filter((i) => i.resolved_at).length };
      }),
    };
  }

  async get_release(args: Args) {
    const project = await this.dir.project(need(args.project, "project"));
    return this.releaseOut(project, (await this.dir.release(project, need(args.release, "release"))).id);
  }

  private async releaseOut(project: Project, id: string) {
    const [r, approvers, issues] = await Promise.all([
      row(this.db.from("releases").select("*").eq("id", id).single()),
      rows(this.db.from("release_approvers").select("profile_id, decision, comment").eq("release_id", id)),
      allRows(() => this.db.from("issues").select(COLUMNS).eq("release_id", id)),
    ]);
    const people = await this.dir.people();
    return {
      project: project.key, name: r!.name, status: r!.status, description: r!.description, notes: htmlToMarkdown(String(r!.notes ?? "")),
      start_date: r!.start_date, release_date: r!.release_date, released_at: r!.released_at,
      approvers: approvers.map((a) => ({ name: people.find((p) => p.id === a.profile_id)?.full_name ?? null, decision: a.decision ?? "pending", comment: a.comment || null })),
      issues: (await this.out(issues)).map(brief),
      url: this.link(`/projects/${project.key}/releases/${id}`),
    };
  }

  async save_release(args: Args) {
    const project = await this.dir.project(need(args.project, "project"));
    const patch: Row = {};
    if (args.name !== undefined) patch.name = need(args.name, "name");
    if (args.description !== undefined) patch.description = text(args.description, "description", 2000) ?? "";
    if (args.notes !== undefined) patch.notes = await this.html(text(args.notes, "notes", 60_000) ?? "");
    if (args.start_date !== undefined) patch.start_date = day(args.start_date, "start_date");
    if (args.release_date !== undefined) patch.release_date = day(args.release_date, "release_date");
    if (args.status !== undefined) patch.status = oneOf(args.status, "status", ["unreleased", "released", "archived"]);
    if (patch.release_date === null) throw new ApiError(400, "A release needs a release_date.");
    if (args.release !== undefined) {
      const r = await this.dir.release(project, need(args.release, "release"));
      if (!Object.keys(patch).length) throw new ApiError(400, "Say what to change.");
      await changed(this.db.from("releases").update(patch).eq("id", r.id), r.name);
      return this.releaseOut(project, r.id);
    }
    if (!patch.name || !patch.release_date) throw new ApiError(400, "A new release needs a name and a release_date. To change one, name it in release.");
    const made = await row(this.db.from("releases").insert({ project_id: project.id, ...patch }).select("id").single());
    return this.releaseOut(project, made!.id as string);
  }

  async update_cycle(args: Args) {
    const project = await this.dir.project(need(args.project, "project"));
    const cycle = await this.dir.cycle(project, need(args.cycle, "cycle"));
    const patch: Row = {};
    if (args.name !== undefined) patch.name = need(args.name, "name");
    if (args.goal !== undefined) patch.goal = text(args.goal, "goal", 2000) ?? "";
    if (!Object.keys(patch).length) throw new ApiError(400, "Say its new name or goal.");
    await changed(this.db.from("cycles").update(patch).eq("id", cycle.id), cycle.name);
    return { project: project.key, cycle: patch.name ?? cycle.name, goal: patch.goal ?? cycle.goal, state: cycle.state, start: cycle.start_date, end: cycle.end_date };
  }

  // ---------------------------------------------------------------------------
  // Saved filters
  // ---------------------------------------------------------------------------

  private filters = () => rows<Row & { id: string; name: string; owner_id: string }>(this.db.from("saved_filters")
    .select("id, name, owner_id, query, visibility, shared_with").order("name"));

  /** A saved filter by name: yours before someone else's of the same name. */
  private async filter(name: string) {
    const all = await this.filters();
    const mine = all.filter((f) => f.owner_id === this.dir.meId && f.name.toLowerCase() === name.trim().toLowerCase());
    return mine.length === 1 ? mine[0] : pick(all, (f) => f.name, name, "saved filter");
  }

  /** A saved filter's query in the words search_issues takes. */
  private async inWords(query: Row) {
    const [projects, types, statuses, people, releases, cycles, fields] = await Promise.all([
      this.dir.projects(), this.dir.types(), this.dir.statuses(), this.dir.people(), this.dir.releases(), this.dir.cycles(), this.dir.fields(),
    ]);
    const word = new Map<string, string>([
      ...projects.map((p) => [p.id, p.key] as const), ...[...types, ...statuses, ...releases, ...cycles].map((x) => [x.id, x.name] as const),
      ...people.map((p) => [p.id, p.full_name] as const),
    ]);
    const issues = await this.dir.issueNames([query.epics, query.parents].flatMap((v) => (Array.isArray(v) ? v.filter((x) => x !== "none") : [])));
    const say = (v: unknown): unknown => (Array.isArray(v) ? [...new Set(v.map(say))] : v === "__none" ? "none" : word.get(v as string) ?? issues.get(v as string)?.key ?? v);
    const names: Record<string, string> = { assignees: "owners", coassignees: "assignees", points: "effort", categories: "status_categories", resolution: "state",
      age: "age_days", statusAge: "status_age_days" };
    const out: Row = {};
    const custom: Row = {};
    for (const [k, v] of Object.entries(query)) {
      if (k.startsWith("cf.")) {
        const f = fields.find((x) => x.id === k.slice(3));
        if (f) custom[f.name] = say(v);
      } else if (k === "resolution") out.state = v === "unresolved" ? "open" : v === "resolved" ? "closed" : "any";
      else if (k === "flagged") out.flagged = v === "yes";
      else if (k === "group" || k === "columns") {
        const shown = (x: unknown) => SHOWN[x as string] ?? fields.find((f) => `cf.${f.id}` === x)?.name ?? x;
        out[k] = Array.isArray(v) ? v.map(shown) : shown(v);
      } else out[names[k] ?? k] = say(v);
    }
    if (Object.keys(custom).length) out.fields = custom;
    return out;
  }

  private async filterOut(f: Row) {
    const people = await this.dir.people();
    return {
      name: f.name, owner: people.find((p) => p.id === f.owner_id)?.full_name ?? null, yours: f.owner_id === this.dir.meId, visibility: f.visibility,
      ...(f.visibility === "people" ? { people: (f.shared_with as string[]).map((id) => people.find((p) => p.id === id)?.full_name).filter(Boolean) } : {}),
      filter: await this.inWords((f.query ?? {}) as Row),
      url: this.link(`/issues?saved=${f.id}`),
    };
  }

  async list_filters() {
    const found = await this.filters();
    const out = [];
    for (const f of found) out.push(await this.filterOut(f));
    return { filters: out };
  }

  async save_filter(args: Args) {
    const before = args.saved_filter ? await this.filter(need(args.saved_filter, "saved_filter")) : null;
    if (before && before.owner_id !== this.dir.meId) throw new ApiError(403, `${before.name} is someone else's. Save your own copy under a new name.`);
    const patch: Row = {};
    if (args.name !== undefined || !before) patch.name = need(args.name, "name");
    if (args.filter !== undefined || !before) {
      const where = (args.filter ?? {}) as Args;
      if (typeof where !== "object" || Array.isArray(where)) throw new ApiError(400, "filter must be an object, as search_issues takes.");
      const kept = (before?.query ?? {}) as Row;
      const asked = Object.entries(await this.queryFrom(where)).filter(([, v]) => v.length && v !== "any");
      patch.query = { ...Object.fromEntries(asked), ...(kept.group ? { group: kept.group } : {}), ...(kept.columns ? { columns: kept.columns } : {}) };
    }
    if (args.group !== undefined || args.columns !== undefined) {
      const query = { ...((patch.query ?? before?.query ?? {}) as Row) };
      if (args.group !== undefined) {
        const g = args.group === null || args.group === "" ? "" : oneOf(args.group, "group", GROUPS);
        if (g) query.group = LIST_KEYS[g] ?? g;
        else delete query.group;
      }
      if (args.columns !== undefined) {
        const allowed = LIST_COLUMNS;
        query.columns = names(args.columns, "columns").map((c) => {
          const known = pick(allowed, (x) => x, c, "column");
          return LIST_KEYS[known] ?? known;
        });
      }
      patch.query = query;
    }
    if (args.visibility !== undefined) patch.visibility = oneOf(args.visibility, "visibility", ["private", "people", "projects"]);
    if (args.people !== undefined) {
      const ids: string[] = [];
      for (const n of names(args.people, "people")) ids.push((await this.dir.person(n)).id);
      patch.shared_with = ids;
      patch.visibility ??= "people";
    }
    const pinned = flag(args.pinned, "pinned");
    let id = before?.id;
    if (before) {
      if (Object.keys(patch).length) await changed(this.db.from("saved_filters").update(patch).eq("id", before.id), before.name);
    } else id = (await row(this.db.from("saved_filters").insert(patch).select("id").single()))!.id as string;
    if (pinned !== undefined) {
      const pin = await row(this.db.from("saved_filter_pins").select("filter_id").eq("filter_id", id).maybeSingle());
      if (pinned && !pin) await rows(this.db.from("saved_filter_pins").insert({ filter_id: id }).select("filter_id"));
      if (!pinned && pin) await rows(this.db.from("saved_filter_pins").delete().eq("filter_id", id).select("filter_id"));
    }
    const after = await row(this.db.from("saved_filters").select("id, name, owner_id, query, visibility, shared_with").eq("id", id).single());
    return this.filterOut(after!);
  }
}

/** What a write answers with: enough to see it landed. */
const brief = (i: Row) => ({ key: i.key, title: i.title, type: i.type, status: i.status, place: i.place, cycle: i.cycle, owner: i.owner, url: i.url });
