// Your own todos and notes, and the todo lists you share. As work.ts, read and
// written in your own session: notes are only ever yours, a list's todos are
// whoever's is on it.
import { addDays, allRows, ApiError, changed, day, each, flag, list, names, need, row, rows, text, today, whole, type Args, type Db, type Row } from "./base.ts";
import { pick, type Directory } from "./directory.ts";

export const NOTE_COLORS = ["yellow", "orange", "red", "pink", "purple", "blue", "teal", "green", "gray", "white"];
export const TODO_VIEWS = ["all", "inbox", "today", "tomorrow", "week"];

interface TodoList { id: string; name: string; owner_id: string; color: string; shared_with: string[] }

export class PersonalOps {
  constructor(private db: Db, private dir: Directory) {}

  // ---------------------------------------------------------------------------
  // Todos
  // ---------------------------------------------------------------------------

  private lists = () => rows<TodoList>(this.db.from("todo_lists").select("id, name, owner_id, color, shared_with").order("position"));

  /** A list by name (yours before one shared with you); null is the Inbox. */
  private async listNamed(name: string): Promise<TodoList | null> {
    if (name.trim().toLowerCase() === "inbox") return null;
    const all = await this.lists();
    const mine = all.filter((l) => l.owner_id === this.dir.meId && l.name.toLowerCase() === name.trim().toLowerCase());
    return mine.length === 1 ? mine[0] : pick(all, (l) => l.name, name, "todo list");
  }

  private async todosOut(found: Row[]) {
    const [lists, people, projects, issues] = await Promise.all([
      this.lists(), this.dir.people(), this.dir.projects(), this.dir.issueNames(found.map((t) => t.issue_id)),
    ]);
    return found.map((t) => ({
      id: t.id, title: t.title, notes: t.notes || null, due: t.due_on, done: !!t.done_at,
      list: t.list_id ? lists.find((l) => l.id === t.list_id)?.name ?? null : "Inbox",
      assignee: people.find((p) => p.id === t.assignee_id)?.full_name ?? null,
      issue: issues.get(t.issue_id as string)?.key ?? null,
      project: projects.find((p) => p.id === t.project_id)?.key ?? null,
    }));
  }

  async list_todos(args: Args) {
    const view = args.view === undefined ? "all" : need(args.view, "view").toLowerCase();
    if (!TODO_VIEWS.includes(view)) throw new ApiError(400, `view must be one of ${TODO_VIEWS.join(", ")}.`);
    const within = args.list ? await this.listNamed(need(args.list, "list")) : undefined;
    const issue = args.issue ? await this.dir.issue(need(args.issue, "issue")) : null;
    const project = args.project ? await this.dir.project(need(args.project, "project")) : null;
    const words = text(args.text, "text", 200)?.trim().toLowerCase();
    const now = today();
    // Weeks end on Sunday, as in the app.
    const sunday = addDays(now, (7 - new Date(`${now}T00:00:00Z`).getUTCDay()) % 7);
    const found = (await allRows(() => {
      const q = this.db.from("todos").select("id, title, notes, due_on, done_at, list_id, assignee_id, issue_id, project_id, position");
      return args.include_done === true ? q : q.is("done_at", null);
    })).filter((t) => {
      const due = t.due_on as string | null;
      const open = !t.done_at;
      if (within !== undefined && t.list_id !== (within?.id ?? null)) return false;
      if (issue && t.issue_id !== issue.id) return false;
      if (project && t.project_id !== project.id) return false;
      if (words && !`${t.title} ${t.notes}`.toLowerCase().includes(words)) return false;
      if (view === "all") return true;
      if (view === "inbox") return t.list_id === null;
      // The dated views leave out what's someone else's to do.
      if (!due || (t.assignee_id && t.assignee_id !== this.dir.meId)) return false;
      if (view === "today") return due === now || (open && due < now);
      if (view === "tomorrow") return due === addDays(now, 1);
      return due <= sunday && (due >= now || open);
    }).sort((a, b) => String(a.due_on ?? "9999").localeCompare(String(b.due_on ?? "9999")) || Number(a.position) - Number(b.position));
    const limit = Math.max(whole(args.limit, 100, 300), 1);
    return { today: now, total: found.length, todos: await this.todosOut(found.slice(0, limit)) };
  }

  async save_todos(args: Args) {
    const { done, errors } = await each(list(args.todos, "todos"), 50, "todos", (t) => text(t.title, "title", 500) ?? text(t.id, "id", 50), async (t) => {
      const id = t.id === undefined ? null : need(t.id, "id");
      const patch: Row = {};
      if (t.title !== undefined || !id) patch.title = need(t.title, "title");
      if (t.notes !== undefined) patch.notes = text(t.notes, "notes", 5000) ?? "";
      if (t.due !== undefined) patch.due_on = day(t.due, "due");
      if (t.list !== undefined) patch.list_id = t.list === null ? null : (await this.listNamed(need(t.list, "list")))?.id ?? null;
      if (t.assignee !== undefined) patch.assignee_id = t.assignee === null ? null : (await this.dir.person(need(t.assignee, "assignee"))).id;
      if (t.issue !== undefined) patch.issue_id = t.issue === null ? null : (await this.dir.issue(need(t.issue, "issue"))).id;
      if (t.project !== undefined) patch.project_id = t.project === null ? null : (await this.dir.project(need(t.project, "project"))).id;
      const finished = flag(t.done, "done");
      if (finished !== undefined) patch.done_at = finished ? new Date().toISOString() : null;
      const columns = "id, title, notes, due_on, done_at, list_id, assignee_id, issue_id, project_id";
      if (!id) return (await row(this.db.from("todos").insert(patch).select(columns).single()))!;
      if (!Object.keys(patch).length) throw new ApiError(400, "Say what to change.");
      const after = await row(this.db.from("todos").update(patch).eq("id", id).select(columns).maybeSingle());
      if (!after) throw new ApiError(404, "There's no such todo of yours.");
      return after;
    });
    return { saved: await this.todosOut(done), errors };
  }

  private async listOut(l: TodoList) {
    const people = await this.dir.people();
    const name = (id: string) => people.find((p) => p.id === id)?.full_name ?? null;
    return { name: l.name, owner: name(l.owner_id), yours: l.owner_id === this.dir.meId, color: l.color, shared_with: l.shared_with.map(name).filter(Boolean) };
  }

  async list_todo_lists() {
    const out = [];
    for (const l of await this.lists()) out.push(await this.listOut(l));
    return { lists: out };
  }

  async save_todo_list(args: Args) {
    const before = args.list === undefined ? null : await this.listNamed(need(args.list, "list"));
    if (args.list !== undefined && !before) throw new ApiError(400, "The Inbox isn't a list: it can't be renamed or shared.");
    const ids = async (v: unknown, field: string) => {
      const out: string[] = [];
      for (const n of names(v, field)) out.push((await this.dir.person(n)).id);
      return out;
    };
    const add = await ids(args.add_people, "add_people");
    const remove = await ids(args.remove_people, "remove_people");
    const patch: Row = {};
    if (args.name !== undefined || !before) patch.name = need(args.name, "name");
    if (args.color !== undefined) patch.color = need(args.color, "color");
    if (!before) {
      const made = await row<TodoList>(this.db.from("todo_lists").insert({ ...patch, ...(add.length ? { shared_with: add } : {}) })
        .select("id, name, owner_id, color, shared_with").single());
      return this.listOut(made!);
    }
    if (remove.length) patch.shared_with = before.shared_with.filter((id) => !remove.includes(id));
    if (Object.keys(patch).length) {
      if (before.owner_id !== this.dir.meId) throw new ApiError(403, "Only its owner renames a list or takes people off it.");
      await changed(this.db.from("todo_lists").update(patch).eq("id", before.id), before.name);
    }
    // Anyone on a list adds people to it.
    if (add.length) await row(this.db.rpc("todo_list_add_people", { p_list: before.id, p_people: add }));
    return this.listOut((await this.lists()).find((l) => l.id === before.id)!);
  }

  // ---------------------------------------------------------------------------
  // Notes
  // ---------------------------------------------------------------------------

  private labels = () => rows<{ id: string; name: string }>(this.db.from("note_labels").select("id, name").order("name"));

  private async noteOut(n: Row, labels: { id: string; name: string }[], most = Infinity) {
    const body = String(n.body ?? "");
    return {
      id: n.id, title: n.title || null, text: body.length > most ? `${body.slice(0, most)}…` : body, ...(body.length > most ? { cut: true } : {}),
      labels: (n.label_ids as string[]).map((id) => labels.find((l) => l.id === id)?.name).filter(Boolean),
      color: n.color, project: (await this.dir.projects()).find((p) => p.id === n.project_id)?.key ?? null, pinned: n.pinned, archived: !!n.archived_at,
      meeting: n.meeting_id ? { title: n.meeting_title, on: n.meeting_on } : null, updated_at: n.updated_at,
    };
  }

  async list_notes(args: Args) {
    const labels = await this.labels();
    const label = args.label ? pick(labels, (l) => l.name, need(args.label, "label"), "label") : null;
    const project = args.project ? await this.dir.project(need(args.project, "project")) : null;
    const words = text(args.text, "text", 200)?.trim().toLowerCase();
    const pinned = flag(args.pinned, "pinned");
    const found = (await allRows(() => this.db.from("notes").select("*"))).filter((n) => !!n.archived_at === (args.archived === true) &&
      (!label || (n.label_ids as string[]).includes(label.id)) && (!project || n.project_id === project.id) &&
      (pinned === undefined || n.pinned === pinned) && (!words || `${n.title} ${n.body} ${n.meeting_title ?? ""}`.toLowerCase().includes(words)))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || String(b.updated_at).localeCompare(String(a.updated_at)));
    const out = [];
    for (const n of found.slice(0, Math.max(whole(args.limit, 50, 200), 1))) out.push(await this.noteOut(n, labels, 400));
    return { total: found.length, notes: out, labels: labels.map((l) => l.name) };
  }

  private async note(id: string) {
    const n = await row(this.db.from("notes").select("*").eq("id", id).maybeSingle());
    if (!n) throw new ApiError(404, "There's no such note of yours.");
    return n;
  }

  async get_note(args: Args) {
    return this.noteOut(await this.note(need(args.id, "id")), await this.labels());
  }

  async save_note(args: Args) {
    const before = args.id === undefined ? null : await this.note(need(args.id, "id"));
    const patch: Row = {};
    if (args.title !== undefined) patch.title = (text(args.title, "title", 200) ?? "").trim();
    if (args.text !== undefined) patch.body = text(args.text, "text", 20_000) ?? "";
    if (args.append !== undefined) {
      const start = String(patch.body ?? before?.body ?? "");
      patch.body = `${start}${start && !start.endsWith("\n") ? "\n" : ""}${text(args.append, "append", 20_000) ?? ""}`;
    }
    if (args.color !== undefined) {
      const c = need(args.color, "color").toLowerCase();
      if (!NOTE_COLORS.includes(c)) throw new ApiError(400, `color must be one of ${NOTE_COLORS.join(", ")}.`);
      patch.color = c;
    }
    if (args.project !== undefined) patch.project_id = args.project === null ? null : (await this.dir.project(need(args.project, "project"))).id;
    const pinned = flag(args.pinned, "pinned");
    if (pinned !== undefined) patch.pinned = pinned;
    const archived = flag(args.archived, "archived");
    if (archived !== undefined) patch.archived_at = archived ? new Date().toISOString() : null;
    if (!before && !String(patch.title ?? "").trim() && !String(patch.body ?? "").trim()) throw new ApiError(400, "A note needs a title or some text.");
    if (!before && archived !== undefined) throw new ApiError(400, "Archive a note once it's made.");
    if (args.labels !== undefined) {
      const known = await this.labels();
      const ids: string[] = [];
      for (const n of names(args.labels, "labels")) {
        const there = known.find((l) => l.name.toLowerCase() === n.trim().toLowerCase());
        // A new one is made, as when it's typed on a note in the app.
        ids.push(there?.id ?? (await row(this.db.from("note_labels").insert({ name: n.trim() }).select("id").single()))!.id as string);
      }
      patch.label_ids = [...new Set(ids)];
    }
    if (before && !Object.keys(patch).length) throw new ApiError(400, "Say what to change.");
    const after = before
      ? await row(this.db.from("notes").update(patch).eq("id", before.id).select("*").single())
      : await row(this.db.from("notes").insert(patch).select("*").single());
    return this.noteOut(after!, await this.labels());
  }
}
