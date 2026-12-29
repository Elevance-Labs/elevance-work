// A tool by name, for whoever is calling: MCP's tools/call and
// POST /v1/<tool> both come through here. Scopes are checked first, then the
// arguments; what the caller may see or change is the database's to say.
import { ApiError, type Args, type Db } from "./base.ts";
import { Directory } from "./directory.ts";
import { PersonalOps } from "./personal.ts";
import { TestOps, type Caller } from "./tests.ts";
import { checkArgs, TOOLS, toolsFor, type ToolDef } from "./tools.ts";
import { WorkOps } from "./work.ts";

export interface Setup {
  caller: Caller
  /** The service role, for the test tools alone. */
  admin: Db
  /** The person's own session: nothing but the test tools works without it. */
  person?: Db
  /** A page of the app, if its address is known. */
  link?: (path: string) => string | null
}

type Tools = Record<string, (args: Args) => Promise<unknown>>;

export class Api {
  readonly tools: ToolDef[];

  constructor(private setup: Setup) {
    this.tools = toolsFor(setup.caller.scopes);
  }

  /** Made anew for each call: what one call looked up may be out of date for the next. */
  private run({ caller, admin, person, link = () => null }: Setup): Tools {
    const tests = new TestOps(admin, caller);
    const testTools: Tools = {
      get_issue: (a) => tests.get_issue(a),
      list_test_cases: (a) => tests.list_test_cases(a),
      save_test_cases: (a) => tests.save_test_cases(a),
      set_automation: (a) => tests.set_automation(a),
      start_run: (a) => tests.start_run(a),
      record_results: (a) => tests.record_results(a),
      finish_run: (a) => tests.finish_run(a),
      get_run: (a) => tests.get_run(a),
      list_runs: (a) => tests.list_runs(a),
    };
    if (!person || !caller.profileId || !caller.scopes.includes("read")) return testTools;
    const directory = new Directory(person, caller.profileId);
    const work = new WorkOps(person, directory, link);
    const own = new PersonalOps(person, directory);
    return {
      ...testTools,
      get_workspace: () => work.get_workspace(),
      get_project: (a) => work.get_project(a),
      search_issues: (a) => work.search_issues(a),
      get_issue: async (a) => work.get_issue(a, await tests.get_issue(a)),
      create_issues: (a) => work.create_issues(a),
      update_issues: (a) => work.update_issues(a),
      move_issues: (a) => work.move_issues(a),
      add_comment: (a) => work.add_comment(a),
      link_issues: (a) => work.link_issues(a),
      list_releases: (a) => work.list_releases(a),
      get_release: (a) => work.get_release(a),
      save_release: (a) => work.save_release(a),
      update_cycle: (a) => work.update_cycle(a),
      list_filters: () => work.list_filters(),
      save_filter: (a) => work.save_filter(a),
      list_todos: (a) => own.list_todos(a),
      save_todos: (a) => own.save_todos(a),
      list_todo_lists: () => own.list_todo_lists(),
      save_todo_list: (a) => own.save_todo_list(a),
      list_notes: (a) => own.list_notes(a),
      get_note: (a) => own.get_note(a),
      save_note: (a) => own.save_note(a),
    };
  }

  async call(name: string, args: Args): Promise<unknown> {
    if (!TOOLS.some((t) => t.name === name)) throw new ApiError(404, `There's no tool ${name}.`);
    const tool = this.tools.find((t) => t.name === name);
    if (!tool) throw new ApiError(403, `This token can't use ${name}. It has ${this.tools.map((t) => t.name).join(", ")}.`);
    const run = this.run(this.setup)[name];
    if (!run) throw new ApiError(403, `${name} works on a person's own access, which this token doesn't have.`);
    checkArgs(tool.inputSchema, args);
    return run(args);
  }
}
