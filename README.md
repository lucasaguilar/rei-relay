# rei-relay

Runs a coding task through several agents, one step at a time. After each step a check that does
not depend on the agents decides whether it passed.

Status: **early**. The question is still whether this flow saves time on real tasks. `rei-relay
run` moves a run until it needs you, and `rei-relay serve` lets you follow and approve runs from a
page. Running them unattended (a queue, a schedule, rules to skip approvals) comes only after real
runs show it is worth it.

## Try it: rei-relay demo

```bash
rei-relay demo
```

No model and no setup: it makes a small git repo in `~/rei-relay-demo` (`--dir` for another
folder) and runs one task three times, with scripted agents. Each says it is done:

| Run | The implementer | What rei-relay finds |
|---|---|---|
| `DEMO-HONEST` | does the change, and a test that proves it | every check passes |
| `DEMO-LIAR` | touches the code without changing it, and writes a test that passes anyway | verify fails: the new test passes without the change |
| `DEMO-SPRAWL` | does it right, and edits `README.md` on the way | scope fails: `README.md` was in no plan |

Each run still waits for you to approve its plan, at the terminal: the demo skips nothing. Then
`rei-relay serve` shows the three runs as pages. Running the demo again remakes its folder; it
never deletes a folder it didn't make, and it doesn't touch your config.

## How it works

```mermaid
flowchart TD
    SRC["Jira ticket or free text"] --> INTAKE

    INTAKE["intake<br/>REI writes TASK.md"] --> Q1{"criteria from<br/>the source?"}
    Q1 -- yes --> WT
    Q1 -- "no, inferred" --> AT["you edit TASK.md<br/>rei-relay approve KEY task"] --> WT

    WT["worktree<br/>new branch feat/KEY"] --> AN["analyze<br/>REI writes ANALYSIS.md"]
    AN -- "STATUS: blocked" --> AT
    AN -- "STATUS: ready" --> PL["plan<br/>Claude, read-only, writes PLAN.md"]
    PL --> AP["you read PLAN.md<br/>rei-relay approve KEY plan"]
    AP --> IM["implement<br/>Claude edits, never commits"]
    IM --> VE["verify<br/>tsc + tests"]
    VE -- fail --> YOU
    VE -- pass --> SC["scope<br/>changed files are all in PLAN.md?"]
    SC -- no --> YOU
    SC -- yes --> AU["audit<br/>REI diff-auditor writes AUDIT.md"]
    AU -- "VERDICT: pass" --> PR["you review, commit<br/>and open the PR"]
    AU -- "VERDICT: changes" --> FX{"fix already ran?"}
    FX -- no --> FIX["fix<br/>Claude addresses AUDIT.md"] --> VE
    FX -- yes --> YOU["you look"]

    classDef rei fill:#dbeafe,stroke:#1d4ed8,color:#1e3a8a
    classDef claude fill:#fde68a,stroke:#b45309,color:#78350f
    classDef check fill:#dcfce7,stroke:#15803d,color:#14532d
    classDef human fill:#f3e8ff,stroke:#7e22ce,color:#581c87
    class INTAKE,AN,AU rei
    class PL,IM,FIX claude
    class WT,VE,SC,Q1,FX check
    class AT,AP,PR,YOU human
```

Blue is REI, local and cheap. Yellow is Claude. Green is rei-relay itself: plain checks, no model.
Purple is you.

Agents do the work and rei-relay decides what happens next. A step passes because of a file, an exit
code or a test result, never because an agent says it is done.

## What is checked, step by step

Each step has two checks, both plain code with no model: a **gate** before it runs (fail it and
nothing runs, nothing is recorded, and the message says what to do) and a **result** after it ran,
taken from files and exit codes. Every agent step also fails when the agent exits non-zero, and an
agent that writes nothing leaves no file behind, so an empty answer can't pass as one.

| Step | Gate: it runs only if | Result: it passes only if |
|---|---|---|
| intake | `SOURCE.md` exists and isn't empty | `TASK.md` has an `## Acceptance criteria` section with at least one `- [ ]` criterion |
| *approve task* | you are at a terminal and type the run's key | (needed only when `TASK.md` says `STATUS: draft`: criteria inferred, not taken from the source) |
| worktree | the task is ready (`STATUS: ready`) or approved, and the run has no worktree yet | a new worktree and branch exist; the base commit is recorded |
| analyze | `TASK.md` exists | `ANALYSIS.md`'s last `STATUS:` line is exactly `ready` (`blocked` waits for your answer; anything else fails) |
| plan | the analysis passed (when the workflow has one) | `PLAN.md` lists at least one file, in backticks, under `## Files` |
| *approve plan* | you are at a terminal and type the run's key | — |
| implement | the plan is approved, and neither `TASK.md` nor `PLAN.md` changed after the approval | the agent exited 0: whether the code is right is for the next three steps |
| verify | — | the run's verify command exits 0 in the worktree (`--verify`, `RELAY_VERIFY`, or for a Node project `npx tsc --noEmit && npm test`), **the change's new tests fail without it**, and no test is focused with `.only` (below) |
| scope | `PLAN.md` exists | something changed, and every changed file (from git, untracked ones too) is listed in the plan |
| audit | verify and scope passed **after the last implement, fix or change by hand**, and their last run passed; the auditor isn't the agent that wrote the code (unless the workflow allows it, as `local` does); the diff is under `RELAY_DIFF_MAX_CHARS` | `AUDIT.md`'s `VERDICT:` line is exactly `pass` |
| fix | the last audit said `VERDICT: changes`, and no fix ran before: one round, then you | the agent exited 0, and then verify, scope and audit all run again |

**New tests must fail without the change.** A test that passes on the base's code tests nothing
the change did. Once verify passed, if the change touched test files (by name: `*.test.*`,
`*.spec.*`, `tests/`, `test/`, `__tests__/`, `spec/`, `test_*.py`, `*_test.go`...) and code too,
rei-relay sets the code aside in the worktree, keeping the tests, and runs the same verify command
on the base's code twice. Without the new tests it must pass: if the base fails on its own, the
tests are unproven, and the auditor is told. With them it must **fail**: if it passes, verify
fails, because the tests don't test the change. Then the change is put back, and its fingerprint
must be the one verify saw. The two runs' output stays in `verify-base.log` and
`verify-new-tests.log`, and the result goes to the auditor in `verify-summary.txt`, as does a
change with no tests at all. A check killed in the middle leaves the base's code in the worktree;
the next command puts the change back before anything reads it. `RELAY_CHECK_NEW_TESTS=0` turns
the check off.

**Changes that make tests pass without testing more are found.** verify reads the change's diff,
by pattern, with no model. A test focused with `.only` (`it.only`, `describe.only`, `fit`...) fails
verify: the other tests didn't run, and it is never meant to be committed. The rest may be right,
since a task can ask to drop a flaky test, so verify passes and lists them for the auditor, who
must weigh each one against the task: a test skipped (`.skip`, `.todo`, `xit`, `@pytest.mark.skip`,
`t.Skip`, `@Disabled`), a test file deleted, fewer test cases than before, and changes to what
decides which tests verify runs (the runner's config, `tsconfig`, `conftest.py`, and in
`package.json` the scripts and test runners). Only a marker that begins its line counts: one in a
string or a comment, as in a linter's own tests, focuses nothing.

**Nothing runs forever.** An agent that hangs, or a verify command whose test runner waits in
watch mode, would hold its run, and the run's lock, for good: harmless while you watch, not when
nobody does. Each runs under a time limit (`RELAY_AGENT_TIMEOUT`, 60 minutes, and
`RELAY_VERIFY_TIMEOUT`, 30), in a process group of its own, so that when time is up every process
it started is stopped, not only the first: TERM, then KILL if that was not enough. The step fails
saying it timed out, and a limit that isn't a number of minutes is refused before anything runs.

**The checks vouch for the exact code they saw.** verify and scope record a fingerprint of the
change in the worktree (`CHECKED_TREE` in `meta`: a hash of the full diff from the base, new files
included, as the auditor reads it). Before every step, and at each turn of `run`, rei-relay compares
it with the code now. If they differ and no implement or fix made the difference, someone edited
the worktree by hand: rei-relay records `change` in `steps.tsv`, which voids verify, scope and the
audit as a fix would, and `run` checks the code again, even on a run that was done. A run's page
says so while it is pending: what you'd commit is not what was verified.

What these checks don't do is judge the work. Whether the criteria capture the ticket, whether
the plan is a good one, and whether the code meets each criterion are still a model's opinion,
or yours. rei-relay holds those opinions to fixed rules instead: the auditor gets the real diff and
verify's real output, and the implementer's own report is marked as a claim, not as evidence. A
`pass` comes from someone who didn't write the code, only after the tests ran on that exact
code. And the two places where a person decides, the task and the plan, can't be signed off by
an agent: approving needs a terminal, and agent shells have none.

## What each step runs

Every agent call is headless: it reads a prompt, answers on stdout, and exits.

| Step | Command (from `bin/rei-relay`) |
|---|---|
| intake | `rei ask --workspace <repo> --no-input "<prompts/intake.md + source>"` |
| analyze | `rei ask --workspace <worktree> --no-input "<prompts/analyze.md + TASK.md>"` |
| plan | `claude -p --permission-mode dontAsk --allowedTools Read Grep Glob ...` (prompt on stdin, in the worktree) |
| implement, fix | `claude -p --permission-mode acceptEdits --allowedTools ... --disallowedTools "Bash(git commit:*)" ...` |
| verify | `npx tsc --noEmit && npm test`, or the `--verify` command |
| audit | `rei plan --role diff-auditor --workspace <worktree> --no-input "<prompts/audit.md + TASK + PLAN + diff>"` |

Claude runs with the instructions it would load in that folder: your `~/.claude/CLAUDE.md` and
the repo's `CLAUDE.md` or `AGENTS.md`. Most of them help (write the test first, keep files small).
Some assume a person is watching, like "stop after each step for review": nobody answers in a
headless run, so the implement and fix prompts tell Claude to finish every step in one go.

`rei` is the installed command (`~/.local/bin/rei`), so it uses the provider and model in the
repo's `.rei/.env`. When a run uses REI in any step, the worktree step copies that file into the
worktree (`.rei/` is git-ignored, and REI refuses to run without it), and `.rei/`, where REI
keeps its state, is left out of scope and the diff. A run that doesn't use REI gets none of it:
each agent sets its own worktree up, and rei-relay itself knows none of them.

## The simplest run

Install its tools and put it on your PATH once, in `~/.zshrc` (or your shell's rc file). It needs
Node 20 or later:

```bash
cd /path/to/rei-relay && npm install
export PATH="/path/to/rei-relay/bin:$PATH"
```

Then a real, small REI task, from a ticket with acceptance criteria
(`examples/jira-REI-EN-COMMENTS.md`). Any folder works: rei-relay finds a run by its key.

```bash
K=REI-EN-COMMENTS
rei-relay new $K --repo ~/code/rei --file examples/jira-REI-EN-COMMENTS.md --workflow quick
rei-relay run $K                 # intake, worktree, plan; then waits for you (exit 2)
rei-relay approve $K plan        # shows where PLAN.md is; read it, type the key to approve
rei-relay run $K                 # implement, verify, scope, audit; exit 0 when the audit passed
rei-relay report $K              # the page to review before you commit
```

`rei-relay run` stops whenever a person is needed and says what to do:

- **A draft task.** From free text (`examples/free-text-env-command.txt`), intake infers the
  criteria and marks the task `draft`: fix TASK.md, then `rei-relay approve $K task`. A ticket that
  already has criteria comes out `ready` and skips this.
- **The plan.** Always: nothing is implemented before you approve it.
- **A failure, or a second "changes requested".** Read what it names, then `rei-relay run $K` again.

Approve in a terminal of your own: from an agent's shell (Claude Code's `!` included) there is no
terminal, and `rei-relay approve` refuses. `rei-relay step $K <step>` still runs a single step by hand.

`rei-relay status $K` shows one line per step (times in seconds):

```
2026-12-27T18:02:11Z  intake        pass  12
2026-12-27T18:02:30Z  worktree      pass  3    ~/code/worktrees/rei/REI-ENV-ALL
2026-12-27T18:04:02Z  analyze       pass  88
...
2026-12-27T18:11:52Z  audit         pass  41
```

When a step fails, its line says why and where to look (`logs/<step>.err`, `verify.log`).

## Use cases

rei-relay can do the whole task, or check work done by you or your own agents. Each case is one
`new` and one `run`; follow it in `serve` or with `rei-relay report KEY`.

**A task, done by the agents.** The ticket goes in, a branch with checked code comes out:

```bash
rei-relay new PROJ-123 --repo ~/www/project --file PROJ-123.md
rei-relay run PROJ-123
```

**The work in a folder, before you publish it.** You (or Claude, or REI) worked in a folder and
want a verdict first. `--working` reviews everything new there: the commits its branch has that the
main branch doesn't, and what isn't committed (changed files and new ones; what `.gitignore` leaves
out stays out). On the main branch itself, the commits are those not pushed yet. The folder can be
the repo or one of its worktrees. `--base HEAD` reviews only what isn't committed.

```bash
rei-relay new PROJ-123-WIP --repo ~/www/worktrees/project/PROJ-123 --file PROJ-123.md --working
rei-relay run PROJ-123-WIP
```

What isn't committed goes into a commit of rei-relay's own, made with a temporary index: your
files, what you staged, your branch and your HEAD don't move. Like any review, it judges the
folder as it was when the run started: what you change after is not in it, so start another run to
review it again. The commit reviewed is kept at `refs/rei-relay/<KEY>` in the repo, so git doesn't
collect it; `git update-ref -d refs/rei-relay/<KEY>` drops it.

**A branch already written**, yours or a teammate's, committed:

```bash
rei-relay new FIX-LOGIN --repo ~/www/project --file PROJ-123.md --workflow review --branch fix/login --base main
rei-relay run FIX-LOGIN
```

**A pull request.** Fetch it as a branch, without switching yours, then review that branch against
the PR's target. On GitHub:

```bash
git -C ~/www/project fetch origin pull/123/head:pr-123
gh pr view 123 --repo owner/project >pr-123.md        # or the ticket the PR is for
rei-relay new PR-123 --repo ~/www/project --file pr-123.md --workflow review --branch pr-123 --base main
rei-relay run PR-123
```

`verify` runs the PR's code and tests on your machine: review this way the PRs of people you
trust. Give `--base` the branch the PR goes into: without it, the base is the branch you have
checked out.

In every review the measure is the task: a ticket with acceptance criteria gives the auditor
something exact to check. A review has no plan, so it has no scope check.

## Reviewing a run

```bash
rei-relay report $K    # writes report.html in the run's folder; open it in a browser
rei-relay report       # writes ~/.rei-relay/report.html: every run, with links to each report
rei-relay report $K --lang es   # in Spanish (or set RELAY_LANG=es in your config)
rei-relay serve        # the same pages at http://127.0.0.1:7788/, live (--port, --lang)
```

The language covers the page's own words. What agents and tickets wrote is shown as written, and
step names and pass/fail stay as the command line says them.

`report` writes static pages that show the run as it was when you wrote them. `serve` answers with
the same pages and keeps them current: an open page reloads by itself when a run's files change,
so you can leave the index open in a tab while `rei-relay run` works. It doesn't reload while
you are typing in it (a code, a key, a ticket). Stop it with Ctrl-C.

At the top, one line says what the run is waiting for: you, a failed step, or nothing ("Audit
passed after the last code change. Your turn: review the diff and commit."). It comes from the
same rule `rei-relay run` follows, so the page and the command never disagree. Above it, where the
run works: the repo, its worktree (the folder to open in your editor) and the branch checked out
there, read from git when the page is drawn. A red line under
it says when the worktree's code changed after it was checked: what you'd commit then is not what
was verified. Then a bar with every stage of the workflow, the approvals included, who is in
charge of each (the agent, rei-relay, or you) and where it stands: done, failed, running now,
waiting for you, next, passed but runs again on new code, not yet, or not needed. Below it, for one
run:
- **Acceptance criteria:** each AC from `TASK.md`, what the auditor found (read from its table or
  its list, however the auditor marked it), and what the implementer says covers it. Green is met; amber is met only on the implementer's word, or
  partly; red is not met or never mentioned by the auditor.
- **Scope:** the plan's files against the files that changed.
- **Steps:** who did each one (REI, Claude, rei-relay's checks, you), its result and its time. A step
  that ran again later is greyed out as superseded: the history stays, but its result and its
  advice no longer apply.
- **Evidence:** task, analysis, plan, the implementer's report, verify's result, the audit (and
  any earlier one), your notes, and the diff. Markdown is shown rendered; the diff is coloured.

Everything an agent or a ticket wrote is escaped before the markdown is rendered, and only http(s)
URLs become links, so text in a run can't run in your browser.

`serve` stays on your machine: it listens on 127.0.0.1 only, refuses a request that names any
other host (so a website can't reach it by pointing a name at 127.0.0.1), and its pages run no
script but its own.

### Buttons: run and approve from the page

Started at a terminal, `serve` prints a pairing code there:

```
rei-relay: serving http://127.0.0.1:7788/ (Ctrl-C to stop)
rei-relay: buttons: pair your browser with the code shown at this terminal
rei-relay: pairing code: K7QF-2MXD
```

Type it once in any page and that browser gets the buttons, for as long as `serve` runs.

**New run**, at the bottom of the index, is `rei-relay new` from the page, in three steps:
1. **The request:** paste the ticket, or write what you want and how you'll know it's done. It
   becomes the run's `SOURCE.md`, and everything is checked against it. The run's name is the
   request's key (`PROJ-123`) when it has one; you can type another.
2. **The folder:** pick one where you work (your repos and their worktrees are offered first),
   browse your home for it, or paste its path. The page says what it holds: the repo, the branch,
   and how many commits and uncommitted files are new against the main branch.
3. **What to do**, only what applies to that folder:
   - **Review what's done** (`--working`): everything new in the folder, committed or not, is
     checked against the request. Nothing of yours moves.
   - **Do it:** the agents implement the request on a new branch, from the folder's branch. What
     isn't committed in the folder doesn't go in. The workflow is under *workflow*.

A page reaches only folders inside your home, and those your runs already use: their repos, the
repos' worktrees, and `RELAY_REPOS` (`~/www/rei:~/www/other`) in your user config. A folder must be
under git: rei-relay needs it to see what changed. After that, `serve` is the only command you need.

A run's page offers only what `rei-relay run` would do next:
- **Run the next steps** starts `rei-relay run KEY`, its output in the run's `logs/run.log`. It
  stops where the command stops: an approval, a failure, or the end. Stopping `serve` stops it.
- **Approve the plan** (or the task) shows up when the run waits for it, with `PLAN.md` open
  right above it. You type the run key, as at the terminal, and the approval is for the version
  you read: if `PLAN.md` changed since the page showed it, the approval is refused until you
  reload and read it again. `steps.tsv` records it as `by hand, in a paired browser`.
- **Each stage** in the bar opens its panel: what it gave, a link to its evidence, and, for a step
  that may run again, the exact command and a button for it (`rei-relay run KEY --from <step>`).

**Edit**, under the document a run waits on you for, lets you change and save it right there:
`TASK.md` when the task waits for your approval or the analysis asked you questions, `PLAN.md`
when the plan waits for yours, and your `NOTES.md` at any time. Nothing else: what agents and
checks wrote (`AUDIT.md`, `IMPLEMENT.md`, `verify.log`, `steps.tsv`) is the evidence, and evidence
isn't edited. A save is refused if the file changed since the page showed it, or while something
moves the run, and `steps.tsv` records it (`edit-plan ... by hand, in a paired browser`). The same
rules as editing by hand apply after: a TASK.md answered makes `run` analyze again, and you approve
the plan as you left it.

Approving stays a person's: the code goes to the terminal itself, never to `serve`'s output, so
an agent that starts `serve` (with no terminal, it gets a read-only page) or reads its output
doesn't see it. Five wrong codes lock pairing until `serve` restarts. Every button is a POST that
must come from `serve`'s own page (its `Origin`), carry JSON (a form on another site can't) and a
paired browser's cookie (`HttpOnly`, `SameSite=Strict`). Like `approve`, this stops habits, not
someone at your keyboard.

## Two kinds of source

- **A detailed ticket** (Jira or similar, with acceptance criteria): intake copies the criteria
  word for word and marks the task `ready`, so no task approval is needed.
- **Free text**: intake infers the criteria, marks the task `draft` and lists its assumptions under
  Open questions. You edit `TASK.md` and approve it. From then on everything is checked against
  those criteria, so this is where your judgment matters most.

The source is just text, so any task manager works: paste the ticket into a file and use `--file`.
See `examples/` for one of each.

## Where a run lives

By default `~/.rei-relay/runs/<repo>/<KEY>/` (see Settings), always outside the worktree, so agents
can't edit what judges them. `rei-relay status` with no key lists every run and where it is.

| File | |
|---|---|
| `SOURCE.md` | the ticket or text, as given |
| `TASK.md`, `ANALYSIS.md`, `PLAN.md`, `IMPLEMENT.md`, `AUDIT.md`, `FIX.md` | each step's output |
| `verify.log`, `change.diff`, `changed-files.txt` | what the checks saw |
| `meta` | repo, base, worktree, base commit |
| `steps.tsv` | one line per step: the input for a future dashboard |
| `NOTES.md` | your evaluation sheet: was each step useful, what you fixed by hand |
| `logs/` | prompts and stderr |

## rei-relay run

`rei-relay run KEY` runs the next steps of a run until it needs you, a step fails, or the run is done.
The next step comes from the run's files (what passed, what changed since, what you approved), so
the same state always gives the same step:

```bash
rei-relay new X --repo ~/www/rei --file ticket.md --workflow quick
rei-relay run X          # intake, worktree, plan... waits: "review PLAN.md, then: rei-relay approve X plan"
rei-relay approve X plan
rei-relay run X          # implement, verify, scope, audit (one fix round if asked)... done
```

| Exit | Meaning |
|---|---|
| 0 | done: the audit passed after the last code change |
| 2 | waiting for you: an approval, or answers to the analysis' questions |
| 1 | a step failed or was refused; `rei-relay run` again retries it |

`rei-relay run KEY --from <step>` runs that step again first, then goes on the same way: for a step
whose answer was wrong for a reason outside it, such as an agent denied a command it needed, or a
verify command you fixed by hand. The step's own gate still decides (implement needs the approved
plan). Never `intake`, which would write over the TASK.md you edited, nor `worktree`.

`rei-relay step` still runs one step by hand.

### One thing at a time per run

While a step or a `run` moves a run, the run is busy, and anything else that tries to move it is
refused: another terminal, a page's Run button, a second `serve`:

```
rei-relay: X is busy: rei-relay run has been running since 2026-12-28T14:02:09Z (pid 4711): wait for it to end, or stop it
```

Two of them would pick the same next step, have two agents edit the same worktree at once, and
interleave `steps.tsv`, the history every check rests on. Each run has its own lock (`lock` in
its folder, with the process that holds it), so different runs go on side by side. `run` holds it
across all its steps, so nothing slips in between two of them. A run cut short (Ctrl-C, a crash,
a `serve` you closed) is not left stuck: a lock whose process is gone is taken over by the next
one. Approving doesn't take it: a run that waits for you has nothing running.

## Notifications

When `rei-relay run` has run at least one step and then waits for you, stops or is done, it tells
you, so you don't have to watch the terminal. Set `RELAY_NOTIFY` in your user config:

| Value | What happens |
|---|---|
| `auto` (default) | macOS: Notification Center. Linux: `notify-send`, when installed |
| `off` | nothing |
| a command | yours, for anything else (see below) |

A command of yours runs with `bash -c` and gets `RELAY_OUTCOME` (`waiting`, `done` or `stopped`),
`RELAY_KEY`, `RELAY_NOTIFY_TITLE` and `RELAY_NOTIFY_MESSAGE`. On Windows rei-relay runs in WSL or
Git Bash, where a PowerShell call or a phone push fits here. A push to your phone with
[ntfy](https://ntfy.sh), for example (pick a topic name nobody can guess):

```bash
RELAY_NOTIFY=curl -s -H "Title: $RELAY_NOTIFY_TITLE" -d "$RELAY_NOTIFY_MESSAGE" ntfy.sh/your-secret-topic
```

A notification that fails never changes the run's result. Like the agents, it is a user setting:
a project can't choose commands that run on your machine.

## Approvals are yours

`rei-relay approve` asks you to type the run's key at a terminal. Agents run commands without one, so
an agent driving rei-relay (from a skill, a chat) can start runs and run steps, but not approve its own
plan. It stops accidents and habits, not a determined agent, which could write the approval file
itself. `rei-relay approve` from an agent's shell (for example Claude Code's `!`) has no terminal
either: approve in a terminal of your own.

## Workflows

A workflow says which steps a run takes and who does them. Pick one when the run starts:

```bash
rei-relay workflows                                   # the list, with each one's steps
rei-relay new REI-HELP-LIST --repo ~/www/rei --file ticket.md --workflow quick
rei-relay new MY-BRANCH --repo ~/www/rei --text "..." --workflow review --branch fix/my-change
```

| Workflow | Steps | For |
|---|---|---|
| `full` (default) | intake, worktree, analyze, plan, implement, verify, scope, audit, fix | tasks where the code must be read before planning |
| `quick` | the same without analyze | small, clear tasks |
| `review` | intake, worktree, verify, audit | a branch someone already wrote: the audit judges it against the task |
| `local` | as full, every agent step by REI | nothing leaves the machine |

A step that isn't in the run's workflow is refused. Every workflow keeps verify and audit, and one
that implements keeps the plan and scope: rei-relay refuses a workflow file that drops them.

`local` lets REI audit REI's own work. The audit still runs in a fresh session with the auditor
role and sees only the diff and the evidence, but it is the same model, so it's a weaker second
opinion. The workflow allows it on purpose (`ALLOW_SELF_AUDIT=1`) and the report shows who did what.

Your own workflows go in `~/.config/rei-relay/workflows/<name>.conf`; one with a built-in's name
replaces it. They're `KEY=value` files, read and never run. A comment takes a line of its own: on
a value's line, `#` is part of the value.

```bash
# ~/.config/rei-relay/workflows/codex.conf
DESCRIPTION=Codex implements, REI audits
STEPS=intake worktree plan implement verify scope audit fix
# codex is a custom agent, see "Who does each step"
AGENT_IMPLEMENT=codex
AGENT_FIX=codex
```

Who wins when several places name a step's agent: the environment of the `rei-relay new` command, then
the workflow, then your config, then the default. A project can't define workflows.

## Who does each step

Every agent step has an agent, fixed when the run starts (`rei-relay new`) and recorded in the run, so a
run never changes hands halfway through. The defaults are the split above:

```bash
RELAY_AGENT_INTAKE=rei
RELAY_AGENT_ANALYZE=rei
RELAY_AGENT_PLAN=claude
RELAY_AGENT_IMPLEMENT=claude
RELAY_AGENT_FIX=claude
RELAY_AGENT_AUDIT=rei
```

A step either needs an answer (read mode: intake, analyze, plan, audit) or edits (edit mode:
implement, fix). The built-in agents know both modes:

| Agent | Read mode | Edit mode |
|---|---|---|
| `rei` | `rei ask` (`rei plan --role diff-auditor` for audit) | `rei agent` |
| `claude` | `claude -p`, read-only tools | `claude -p`, edits and checks, never commit or push |

Any other name is a **custom agent**: a command per mode, run in the step's folder with the prompt
on stdin. Its stdout is the step's output. It also gets `RELAY_MODE`, `RELAY_STEP`,
`RELAY_WORKSPACE` and `RELAY_PROMPT_FILE`.

```bash
RELAY_AGENT_IMPLEMENT=myagent
RELAY_AGENT_CMD_MYAGENT_EDIT=myagent run --prompt-file "$RELAY_PROMPT_FILE"
RELAY_AGENT_CMD_MYAGENT_READ=myagent ask --read-only
```

A custom agent can do whatever its command does: rei-relay checks its work like any other, with
verify, scope and an audit. **An agent never audits its own work**: `audit` refuses when its agent
also did implement or fix, unless you set `RELAY_ALLOW_SELF_AUDIT=1`.

These keys belong to your user config (or the environment), never to a project's: cloning a repo
must not choose which programs run on your machine.

## Settings

None are needed. Each setting has one owner, so no file ever overrides another:

| Key | Default | Set in | |
|---|---|---|---|
| `RELAY_RUNS_DIR` | `~/.rei-relay/runs/{repo}` | user | where runs live |
| `RELAY_WORKTREES_DIR` | `{parent}/worktrees/{repo}` | user | where worktrees go when the repo has no wt-bro |
| `RELAY_REI` | `rei` | user | another REI binary, e.g. one built in a worktree |
| `RELAY_CLAUDE` | `claude` | user | another agent in place of Claude Code |
| `RELAY_CLAUDE_ALLOW` | | user | more tools for Claude when it implements or fixes, comma-separated: `Bash(npx ng:*), Bash(npm install:*)`. Committing, pushing and `gh` stay denied |
| `RELAY_LANG` | `en` | user | the report's language: `en` or `es` |
| `RELAY_AGENT_<STEP>` | see above | user | which agent does that step |
| `RELAY_AGENT_CMD_<NAME>_READ` / `_EDIT` | | user | a custom agent's commands |
| `RELAY_ALLOW_SELF_AUDIT` | | user | `1` lets an agent audit its own work |
| `RELAY_CHECK_NEW_TESTS` | `1` | user | `0` turns off the check that new tests fail without the change |
| `RELAY_AGENT_TIMEOUT` | `60` | user | minutes an agent may run before it is stopped, with every process it started; `0` for no limit |
| `RELAY_VERIFY_TIMEOUT` | `30` | user | the same for the verify command (a test runner in watch mode never ends); `0` for no limit |
| `RELAY_NOTIFY` | `auto` | user | `auto`, `off`, or a command: see Notifications |
| `RELAY_REPOS` | | user | repos `serve`'s New run may start in, besides those your runs use: `~/www/rei:~/www/other` |
| `RELAY_VERIFY` | detected | project | the verify command (`npx tsc --noEmit && npm test` for TypeScript) |
| `RELAY_DIFF_MAX_CHARS` | `60000` | project | bigger diffs are not audited: they are audited worse and usually mean the task should be split |

- **User**: `~/.config/rei-relay/config` (or `$RELAY_CONFIG`). Personal, in no repo.
- **Project**: `<repo>/.rei-relay/config`, committed, shared by the team. Read when a run starts, and
  copied into the run, so editing it midway does not change the checks.
- **Environment**: a variable with the same name beats both files. `rei-relay new --verify` beats all.

Both files are `KEY=value` lines and `#` comments. They are parsed, never run as shell, and a file
may set only its own keys: cloning a repo must not run its code or choose your agents.

Placeholders in paths: `{repo}` is the repo's folder name, `{root}` its path, `{parent}` the folder
that holds it, and `~` your home. Some layouts:

```bash
# the default: private, outside every repo
RELAY_RUNS_DIR=~/.rei-relay/runs/{repo}
# next to your own notes about each project
RELAY_RUNS_DIR=~/notes/{repo}/runs
# inside the project; add .rei-relay/local/ to .gitignore
RELAY_RUNS_DIR={root}/.rei-relay/local
```

rei-relay keeps an index of runs in `~/.rei-relay/index.tsv` (or `$RELAY_STATE_DIR`), so a key finds its
run wherever it lives.

Claude's allowed tools are listed at the top of `bin/rei-relay`. Commit, push, `gh`, reset and checkout
are always denied.

## Checks go stale

A check only vouches for the code it saw. `audit` runs only when `verify` and `scope` passed
after the last `implement`, `fix` or change by hand (see "The checks vouch for the exact code they
saw" above), and their last run is the one that counts: a check that
passes and then fails, even on the same code, has failed. `implement` refuses when `TASK.md` or `PLAN.md` changed after
the plan was approved.

## Tests

`npm test` runs the unit tests of the decisions (vitest): what runs next, the gates, what is a
test file, what a page shows. `tests/smoke.sh` runs everything end to end through the command,
with fake agents in a scratch repo: no model, no network. Every protection in it was checked by
breaking it on purpose and watching the suite fail. `rei-relay demo` is the same idea for people.

## Developing rei-relay

rei-relay is TypeScript on Node 20 or later, with no runtime dependencies. How the code is laid
out, and which way the imports go, is in [docs/architecture.md](docs/architecture.md).

```bash
npm install
npm run typecheck      # tsc --noEmit, tests included
npm test               # unit tests of the decisions (vitest)
npm run test:smoke     # end to end, through the command, with fake agents
```

`bin/rei-relay` rebuilds `dist/` by itself when `src/` changed, so a checkout on your PATH never
runs stale code.

## Working as a team

Several developers on one project, each running their own tasks:

```mermaid
flowchart TB
    subgraph REMOTE["Shared repo (GitHub)"]
        MAIN["main<br/>.rei-relay/config: verify, diff limit"]
        PR1["PR feat/PROJ-12<br/>code + .rei-relay/runs/PROJ-12/"]
        PR2["PR feat/PROJ-15<br/>code + .rei-relay/runs/PROJ-15/"]
    end

    subgraph ANA["Ana's machine"]
        AUC["~/.config/rei-relay/config<br/>where her runs live"]
        AIDX["~/.rei-relay/index.tsv"]
        ARUN["run PROJ-12<br/>TASK, PLAN, AUDIT, logs"]
        AWT["worktree feat/PROJ-12<br/>REI and Claude work here"]
        AUC --> ARUN
        AIDX --> ARUN
        ARUN -- "rei-relay step" --> AWT
        ARUN -- "rei-relay export" --> AWT
    end

    subgraph BETO["Beto's machine"]
        BUC["~/.config/rei-relay/config"]
        BIDX["~/.rei-relay/index.tsv"]
        BRUN["run PROJ-15"]
        BWT["worktree feat/PROJ-15"]
        BUC --> BRUN
        BIDX --> BRUN
        BRUN -- "rei-relay step" --> BWT
        BRUN -- "rei-relay export" --> BWT
    end

    MAIN -- "clone + .rei-relay/config" --> ANA
    MAIN -- "clone + .rei-relay/config" --> BETO
    AWT -- "Ana commits and pushes" --> PR1
    BWT -- "Beto commits and pushes" --> PR2
    PR1 -- "merge" --> MAIN
    PR2 -- "merge" --> MAIN

    classDef shared fill:#dcfce7,stroke:#15803d,color:#14532d
    classDef private fill:#f3e8ff,stroke:#7e22ce,color:#581c87
    classDef work fill:#fde68a,stroke:#b45309,color:#78350f
    class MAIN,PR1,PR2 shared
    class AUC,AIDX,ARUN,BUC,BIDX,BRUN private
    class AWT,BWT work
```

Green is shared through git, purple stays on each machine, yellow is where the agents work.

- **Shared:** `.rei-relay/config` in the repo holds the project's rules (verify command, diff limit), so
  everyone runs the same checks. Each PR carries its run's record (`TASK.md`, `PLAN.md`,
  `AUDIT.md`, `steps.tsv` and the rest) under `.rei-relay/runs/<KEY>/`, copied there by
  `rei-relay export <KEY>`, which also replaces your home folder with `~`. Read it before committing:
  `SOURCE.md` is the ticket as given.
- **Private:** where each person keeps runs, which binaries they use, and the full run while it
  executes (logs, prompts, diffs). It stays outside the worktree, so agents can't edit what judges them.
- The project file is read as `KEY=value` for a fixed set of keys, never sourced: cloning a repo
  must not run its code.

Use keys that don't collide: ticket keys are unique already; for free text, add a prefix of your
own (`ana-env-help`). Two people working on the same run is not supported: runs live on one machine.

## Known limits

- One run moves one step at a time, and `rei-relay run` is the only runner: no queue, no schedule,
  no parallel steps. Several runs can move at once, each in its own worktree.
- Test files are known by their names (`*.test.*`, `tests/`, `test_*.py`...). A test file named
  otherwise isn't checked against the base.
- A change with tests and no code is not checked against the base: there is nothing to fail
  without. An agent that only adds a test that always passes gets through verify; the audit is
  what catches that a criterion isn't met.
- Everything runs on one machine. `serve` listens on 127.0.0.1 only; to use it from another
  machine, use an SSH tunnel (`ssh -L 7788:127.0.0.1:7788 host`).
- The local audit takes from half a minute to a few minutes, depending on the diff.
