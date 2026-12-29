# rei-relay architecture

A guide for developers who want to change rei-relay: where each kind of code lives, which way
the imports go, and how a command moves through the layers. The README covers how to use it.

## The one rule everything serves

**A step passes because of files and exit codes, never because an agent says so.** Agents (REI,
Claude, your own) do the work. rei-relay decides, from what is on disk, whether that work counts.
The architecture exists to keep those decisions in one place, pure and tested, and away from the
code that talks to processes, files and the terminal.

## The layers

```mermaid
flowchart TB
    subgraph delivery["delivery: how a person reaches it"]
        CLI["cli/<br/>the rei-relay command"]
        SRV["server/<br/>rei-relay serve, a local page"]
    end
    APP["app/<br/>use cases: new, step, run, approve, status, export, report"]
    REP["report/<br/>pure rendering: run data in, HTML out"]
    DOM["domain/<br/>pure decisions: next step, gates, stale checks,<br/>workflows, agents, config, file formats"]
    PORTS["ports/<br/>interfaces: RunStore, Vcs, Agents, Shell,<br/>Notifier, Approver, Files, Clock, Output"]
    ADP["adapters/<br/>node:fs, git, rei / claude / custom agents,<br/>osascript / notify-send, /dev/tty"]
    CLI --> APP
    SRV --> APP
    APP --> DOM
    APP --> PORTS
    APP --> REP
    REP --> DOM
    ADP -. implements .-> PORTS
    ADP --> DOM
    CLI -. "compose.ts wires" .-> ADP
```

| Folder | What it holds | May import | In Angular terms |
|---|---|---|---|
| `src/domain/` | Every decision, as pure functions over data: which step runs next, why a step may not run, whether a check is stale, how settings rank, the formats of the run files | nothing outside `domain/` | models and pure services |
| `src/ports/` | The interfaces between the use cases and the world | `domain/` types | injection tokens / abstract classes |
| `src/adapters/` | The real implementations: files, git, child processes, the terminal | `ports/`, `domain/`, `node:*` | providers |
| `src/report/` | The HTML pages: a run's state, criteria, scope, steps and evidence, and the index of runs. Pure like `domain/`: it gets a run as data and returns a string, and its "what's next" line is `domain/next-step.ts`'s answer, so the page and `rei-relay run` never disagree | `domain/` | presentational components |
| `src/app/` | The use cases: one function per command, built from domain decisions and port calls | `domain/`, `ports/`, `report/` | facade services |
| `src/server/` | `rei-relay serve`: `routes.ts` turns a request into a response (pages, their versions, the page's script, refusals), `actions.ts` the buttons' POSTs, `pairing.ts` the code and sessions, `serve.ts` the HTTP glue | `app/`, `node:*` | routes and components, for the browser |
| `src/cli/` | Argument parsing, exit codes, and `compose.ts`, the one place that picks the real adapters | everything | routes and components, plus the app module's providers |

### The four rules

1. **`domain/` imports nothing** beyond itself: no `node:fs`, no `process`. That is what lets every
   decision be tested with a literal in a millisecond. (A test may read a file; the code may not.)
2. **`adapters/` implement `ports/`, and only `cli/compose.ts` creates them.** A use case receives
   a `Context` with everything it may touch and never builds an adapter itself.
3. **`cli/` and `server/` only call `app/`.** So the terminal and a web page always do
   exactly the same thing: there is one `runUntilStop`, not one per frontend.
4. **The run files are the contract.** `meta`, `steps.tsv` and `approved/` are read and written in
   the formats of `domain/run-files.ts`. Runs written by older versions keep working, and any
   number of frontends can look at the same run without a database.

## The run folder: the contract

| File | Written by | What it is |
|---|---|---|
| `meta` | `new`, `worktree` | Append-only `KEY=value` lines; the last value of a key wins. The run's rules (verify, diff limit), its workflow and steps, its agents, its worktree and base commit, and `IGNORE`, the worktree folders its agents said are theirs (scope and the diff leave them out), all fixed when they are decided |
| `steps.tsv` | every step, approvals, export | The history: `time \t step \t result \t seconds \t detail`. Every gate reads it |
| `lock` | `step` and `run`, while they move the run | `pid \t since \t what`: who is moving the run now (`domain/run-lock.ts`). Created with O_EXCL, so of two at once only one gets it; removed when the step or the run ends. A lock whose process is gone is stale and taken over |
| `approved/task`, `approved/plan` | `approve` only | A person's approval, at a terminal. Its mtime matters: a TASK.md or PLAN.md newer than the approval voids it |
| `SOURCE.md` | `new` | The ticket or text as given |
| `TASK.md`, `ANALYSIS.md`, `PLAN.md`, `IMPLEMENT.md`, `FIX.md`, `AUDIT.md` | the agents | Their answers. rei-relay reads only fixed lines from them: `STATUS:`, `VERDICT:`, the criteria checkboxes, the paths under `## Files` |
| `verify.log`, `verify-summary.txt`, `changed-files.txt`, `change.diff`, `claims.md` | the checks | Evidence, for the auditor and the report |
| `logs/<step>.prompt`, `logs/<step>.err` | each agent step | Exactly what the agent was sent, and its errors |

The index (`~/.rei-relay/index.tsv`, one `KEY \t folder` line per run) is how a key finds its
folder, wherever each person keeps their runs.

## The life of a command: `rei-relay run KEY`

1. `bin/rei-relay` (a few lines of bash) rebuilds `dist/` if `src/` changed, then runs
   `dist/cli/bin.js`.
2. `cli/main.ts` reads the arguments. `cli/compose.ts` reads your user config, merges it under
   the environment (`domain/config.ts` decides who wins), and builds the `Context`.
3. `app/run-step.ts` `runUntilStop` loops:
   - It asks the run's `RunStore` for a **snapshot**: meta, history, and the few facts about the
     files that the gates need (which exist, which are empty, which is newer).
   - `domain/next-step.ts` `nextStep(snapshot)` answers: run a step, wait for you, stop, or done.
     Same files, same answer: no agent chooses what happens next.
   - To run a step, `runStep` asks `domain/gates.ts` `refusal(step, snapshot)` whether it may.
     A refusal is not a failed step: nothing is recorded and the message says what to do.
   - `app/steps.ts` does the step: writes the prompt (`app/prompts.ts`), calls the agent through
     the `Agents` port, and judges the result from the files it left.
   - The result goes to `steps.tsv`, and the loop starts over with a new snapshot.
4. When the loop stops, the `Notifier` port tells you (if any step ran), and the exit code says
   why: 0 done, 2 waiting for you, 1 a step failed.

### And a page: `rei-relay serve`

A browser asks for `/run/KEY`. `server/routes.ts` checks the request is local and read-only, then
calls `app/report.ts` `runPage`, which builds the run's data from its `RunStore` (the same
snapshot `run` uses) and hands it to `report/run-page.ts`. The route adds one tag, `/page.js`,
with a hash of the page. Every two seconds the page asks `/run/KEY/version` for the hash of the
page as it would be now, and reloads when it differs. No watcher and no state: a page is just
the run's files, drawn again.

A button is a POST to `server/actions.ts`, which checks the browser is paired and the request is
serve's own, then calls `app/actions.ts`: `approveFromPage` (the run key typed, the file's hash
unchanged, the gate the one `nextStep` waits for) or `startRun`, which starts `rei-relay run KEY`
as a child process through the `Shell` port. The approval is written by the same
`recordApproval` the terminal's `approve` uses.

## How a check knows it's stale

A check vouches only for the code it saw. So the gates never ask "did verify pass?" but "did
verify pass **after the last implement or fix**?" (`domain/history.ts` `passedSince`). For example:

```
implement pass
verify    pass   <- vouches for the implement above
audit     fail   (changes requested)
fix       pass   <- the code changed: the verify above no longer counts
verify    ?      <- the audit refuses to run until a verify passes here
```

And the newest answer wins: a check counts only if its **last** run passed. A verify that passes,
then fails on the same code, no longer vouches for it: something the history can't see changed
(a file edited by hand in the worktree, a flaky test), and the run stops there instead of moving on.

The same idea, with file times instead of history, covers approvals: a PLAN.md edited after
`approve plan` was never approved (`domain/snapshot.ts` `planApproved`).

## Where to change what

| You want to | Change |
|---|---|
| Add a workflow | Nothing in code: a `KEY=value` file in `workflows/` (built in) or `~/.config/rei-relay/workflows/` (yours). `domain/workflow.ts` `checkWorkflow` says what one must keep |
| Use another agent | Usually nothing in code: a custom agent in the user config (`RELAY_AGENT_CMD_<NAME>_READ` / `_EDIT`). A new built-in agent goes in `adapters/agents.ts`: how it is called (`invocation`), and what a new worktree needs for it and which of its folders aren't the change (`prepareWorktree`, as REI's `.rei/`) |
| Change when a step may run | `domain/gates.ts`, with a test in `gates.test.ts` |
| Change what runs next | `domain/next-step.ts`, with a test in `next-step.test.ts` |
| Change the demo | `app/demo.ts` (the playground, the three runs, built on `newRun`, `runUntilStop` and `approve`, with nothing skipped) and the scripted agents in `demo/agents/`. The CLI builds each run's context with the demo's settings, so your config is never read for agents nor written |
| Change how long a command may run | `domain/limits.ts` (the settings and their defaults); `adapters/watchdog.ts` stops the command and its whole process group, and marks the time-out so an exit code is never taken for one |
| Change which test changes are flagged | `domain/test-changes.ts`: the patterns, read from the diff (a focused test fails verify, the rest are notes for the auditor), with a test for each in `test-changes.test.ts` |
| Change the check of new tests | `domain/test-files.ts` says which files are tests; `app/new-tests.ts` runs verify on the base's code with and without them; `adapters/aside.ts` sets the change aside and puts it back, in an order that survives being killed |
| Change what counts as a code change | `domain/history.ts` `CODE_CHANGES` (implement, fix, and change: rei-relay's record of a hand edit). `app/tree.ts` fingerprints the code verify and scope saw and notices when it differs |
| Change what a step does | `app/steps.ts`. If it needs something new from the world, add it to a port first |
| Add a setting | `domain/config.ts`: put the key in `USER_KEYS` or `PROJECT_KEYS`. A key that names a program or a command is the user's, never the project's: cloning a repo must not choose what runs on your machine |
| Notify somewhere new | Usually a command in `RELAY_NOTIFY`; a built-in one goes in `adapters/terminal.ts` |
| Change a page | `src/report/`: `view.ts` reads the run, `run-page.ts` and `index-page.ts` draw it, `text.ts` holds its words in each language |
| Change what a page may edit | `app/actions.ts` `editableFiles`: the document the gate waits on (from `nextStep`) and NOTES.md, never an agent's or a check's output. `saveFromPage` checks the hash and holds the run's lock while it writes |
| Change what the New run form may pick | `app/new-from-page.ts`: the repos (`knownRepos`), what may be added (`addRepoFromPage`: a git repo's root, inside your home) and suggested (`repoSuggestions`), and the checks before it calls the same `newRun` as the command |
| Add to `serve` (a route, a button) | A route in `src/server/routes.ts`, a button in `src/server/actions.ts`, both calling an `app/` function, so the page and the command do the same thing. What a page offers comes from `app/actions.ts` `controlsFor`, which asks `nextStep`: a button never offers what the command wouldn't do. Anything that changes a run sits behind pairing |

## Testing

- **Unit tests** (`npm test`, vitest) cover `domain/`. A run is a literal: `__fixtures__/run.ts`
  writes a history as `"plan pass"` and a file's mtime as its order, because the gates only ever
  ask which of two files is newer.
- **The smoke suite** (`npm run test:smoke`, `tests/smoke.sh`) drives the real command end to end
  with fake agents, a scratch repo and a fake HOME. It knows nothing of the implementation, which
  is how the bash and TypeScript versions were held to the same behaviour.
- **Prove a test can fail.** Break the rule it guards and watch it go red before trusting green.
  Some rules are enforced twice on purpose (`nextStep` won't offer a second fix, and the fix gate
  refuses one): break one and the smoke suite still passes, so the unit test is the one that
  guards it.
