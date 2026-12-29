// Writes what a delivery says (parse.ts) into `issue_dev_links`, for the keys
// that are real issues. Run with the service role: there are no client writes.
//
// Written against the few PostgREST calls it makes (Db), so the browser tests
// run it on their in-memory database (test/github.test.tsx).
import type { Parsed } from "./parse.ts";

interface Result {
  data: unknown;
  error: { message: string } | null;
}
interface Query extends PromiseLike<Result> {
  eq(column: string, value: unknown): Query;
  in(column: string, values: readonly unknown[]): Query;
  not(column: string, operator: string, value: unknown): Query;
}
export interface Db {
  from(table: string): {
    select(columns: string): Query;
    delete(): Query;
    upsert(rows: object[], options: { onConflict: string }): PromiseLike<Result>;
  };
}

async function done(query: PromiseLike<Result>) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export async function record(db: Db, { links, removed, pull }: Parsed, now = new Date().toISOString()) {
  for (const gone of removed) {
    await done(db.from("issue_dev_links").delete().eq("kind", "branch").eq("repo", gone.repo).eq("ref", gone.ref));
  }

  // Only keys that are issues: text that merely looks like one (UTF-8, SHA-256) links nothing.
  const keys = [...new Set(links.map((l) => l.key))];
  const issues = keys.length ? await done(db.from("issues").select("id, key").in("key", keys)) as { id: string; key: string }[] : [];
  const idOf = new Map(issues.map((i) => [i.key, i.id]));
  const rows = links.flatMap(({ key, ...link }) => {
    const issue_id = idOf.get(key);
    return issue_id ? [{ ...link, issue_id, happened_at: link.happened_at ?? now, updated_at: now }] : [];
  });

  if (pull) {
    const stale = db.from("issue_dev_links").delete().eq("kind", "pull_request").eq("repo", pull.repo).eq("ref", pull.ref);
    const named = [...new Set(rows.map((r) => r.issue_id))];
    await done(named.length ? stale.not("issue_id", "in", `(${named.join(",")})`) : stale);
  }
  if (rows.length) await done(db.from("issue_dev_links").upsert(rows, { onConflict: "issue_id,kind,repo,ref" }));
  return { linked: rows.length, removed: removed.length };
}
