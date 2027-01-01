// The page for one run: its state, the criteria, the scope, the steps and the evidence.
//
// Every piece of text in a run was written by an agent or came from a ticket, so all of it is
// escaped before it reaches the page: a ticket that contains <script> must show the tag, not run it.

import { basename } from "../domain/config.js";
import { failedLog, LOG_COLOUR, logTail } from "./logs.js";
import { esc, inlineMarkdown, renderDiff, renderMarkdown } from "./markdown.js";
import { fmtSecs, page, pairingBox, pill, resultCls, type Controls, type Links } from "./page.js";
import type { Text } from "./text.js";
import { stages, type Stage } from "./stages.js";
import { answeredAnalysis, nextStep } from "../domain/next-step.js";
import { redoable, redoRefusal } from "../domain/redo.js";
import { criteriaTable, scopeTable, stepsTable, tiles } from "./run-tables.js";
import * as v from "./view.js";

const STATE_MARK: Record<string, string> = {
  done: "✓", failed: "✗", running: "●", waiting: "✋", next: "→", stale: "↻", pending: "·", skipped: "–",
};

// Where each step's evidence is on this page: the panel links there, and the script opens it.
const EVIDENCE: Record<string, string> = {
  intake: "ev-TASK.md", analyze: "ev-ANALYSIS.md", plan: "ev-PLAN.md", "approve-plan": "ev-PLAN.md", "approve-task": "ev-TASK.md",
  implement: "ev-IMPLEMENT.md", fix: "ev-FIX.md", verify: "ev-verify", scope: "scope", audit: "ev-AUDIT.md",
};

// Every stage of the workflow, who is in charge of it, and where it stands: the run at a glance.
// Each is a link to its panel, which the CSS shows while it is the page's target: no script needed.
function stageBar(run: v.RunSource, t: Text, c?: Controls): string {
  const all = stages(run.snapshot, run.busy ?? false);
  const label = (s: Stage) => (s.name === "approve-task" ? t.stages.approveTask : s.name === "approve-plan" ? t.stages.approvePlan : s.name);
  const whoOf = (s: Stage) => (s.who === "you" ? t.stages.you : s.who === "relay" ? "rei-relay" : v.actorLabel(s.who));
  const items = all.map((s) => {
    const tip = t.stages.state[s.state] + (s.detail ? `: ${s.detail}` : "");
    return `<li class="stage st-${s.state}" title="${esc(tip)}"><a href="#stage-${esc(s.name)}"><span class="mark">${STATE_MARK[s.state] ?? ""}</span>` +
      `<b>${esc(label(s))}</b><span class="who ${v.actorCls(s.who)}">${esc(whoOf(s))}</span></a></li>`;
  });
  return `<ol class="stages" id="stages" aria-label="${esc(t.stages.label)}">${items.join("")}</ol>` +
    all.map((s) => stagePanel(run, t, s, label(s), whoOf(s), c)).join("");
}

// One stage up close: what it gave, where its evidence is, and how to run it again and go on.
// The command is the same at a terminal; the button, only where serve says the step may run again.
function stagePanel(run: v.RunSource, t: Text, s: Stage, label: string, who: string, c?: Controls): string {
  const key = run.snapshot.meta.get("KEY") || basename(run.dir);
  const options = { allowSelfAudit: false };
  const again = c?.redo ? c.redo.includes(s.name) : redoable(run.snapshot, options).includes(s.name);
  const ran = run.snapshot.steps.some((r) => r.step === s.name);
  const why = ran && !again && !s.name.startsWith("approve-") ? redoRefusal(s.name, run.snapshot, options) : undefined;
  const ev = EVIDENCE[s.name];
  const button = again && c?.paired && !c.running
    ? `<div class="controls" data-key="${esc(key)}"><button data-action="redo" data-step="${esc(s.name)}">${esc(t.stages.redo(s.name))}</button>` +
      `<div class="msg"></div></div>`
    : "";
  return `<div class="stage-panel" id="stage-${esc(s.name)}"><a class="close" href="#stages">×</a>` +
    `<p><b>${esc(label)}</b> · ${esc(who)} · ${esc(t.stages.state[s.state] ?? s.state)}${s.detail ? `: ${esc(s.detail)}` : ""}</p>` +
    // Evidence only once the step ran: before, the link would lead to nothing, or to an old file.
    (ev && ran ? `<p><a href="#${esc(ev)}">${esc(t.stages.evidence)}</a></p>` : "") +
    (!ran && s.state !== "running" ? `<p class="mut">${esc(t.stages.notYet)}</p>` : "") +
    (again ? `<p class="mut">${esc(t.stages.redoNote)}</p><pre class="cmd">rei-relay run ${esc(key)} --from ${esc(s.name)}</pre>${button}` : "") +
    (why ? `<p class="mut">${esc(why)}</p>` : "") +
    // A blocked analysis is answered in TASK.md: edited right here, where the questions are.
    (s.name === "analyze" && (s.state === "failed" || s.state === "waiting") ? editor(c, "TASK.md", run.read("TASK.md"), t, t.controls.editFile("TASK.md")) : "") + `</div>`;
}

// Where the run works, in full: which repo, which folder to open, which branch to commit on.
function whereLine(repo: string, where: v.RunSource["where"], t: Text): string {
  const parts = repo ? [`${t.where.repo} <code>${esc(repo)}</code>`] : [];
  if (where?.worktree) {
    parts.push(`${t.where.worktree} <code>${esc(where.worktree)}</code>${where.gone ? ` (${esc(t.where.gone)})` : ""}`);
    if (where.branch) parts.push(`${t.where.branch} <code>${esc(where.branch)}</code>`);
    else if (!where.gone) parts.push(esc(t.where.detached));
  }
  return parts.length ? `<div class="where">${parts.join(" · ")}</div>` : "";
}

// Why the last step failed, from the log it names: the person reads the cause where the failure is,
// without going to find a file. Only the end: the cause is what a step writes last.
function why(run: v.RunSource, t: Text, links: Links): string {
  const path = failedLog(run.snapshot);
  const tail = path ? logTail(run.read(path)) : "";
  if (!path || !tail) return "";
  const key = run.snapshot.meta.get("KEY") || basename(run.dir);
  // A log in logs/ has a page of its own; verify's is under Evidence, further down.
  const whole = path.startsWith("logs/") ? `<a href="${esc(links.log(key, run.dir, path.slice(5)))}">${esc(t.wholeLog)}</a>` : "";
  return `<div class="why"><span class="mut">${esc(t.why)} <code>${esc(path)}</code></span><pre>${esc(tail)}</pre>${whole}</div>`;
}

// What to do at each wait, where the person is: open, since it is what they came to the page for.
function help(run: v.RunSource, t: Text): string {
  const reason = v.waitingFor(run.snapshot);
  if (!reason) return "";
  return `<details class="help" id="help" open><summary>${esc(t.help.title)}</summary><ul>` +
    t.help[reason].map((l) => `<li>${esc(l)}</li>`).join("") + `</ul></details>`;
}

// Your own agent can help at a wait or after a failure, from the folder the run works in: where to
// open it, where it reads the evidence, and what to ask, ready to copy.
function agentBox(run: v.RunSource, t: Text): string {
  const a = run.agent;
  if (!a) return "";
  // Answered once, the questions may still need your agent's help: the same prompt as before.
  const reason = v.waitingFor(run.snapshot) ?? (answeredAnalysis(run.snapshot) ? "answer" : undefined);
  // Scope finding nothing changed has no log: what the implementer wrote says why.
  const lastStep = run.snapshot.steps.at(-1)?.step;
  const log = failedLog(run.snapshot) ?? (lastStep === "scope" || lastStep === "implement" ? "IMPLEMENT.md" : undefined);
  const failed = !reason && v.stateOf(run.snapshot, t)[0] === "bad";
  if (!reason && !failed) return "";
  // A review the audit stopped: the findings are the question, and the fixes go in that folder.
  const next = nextStep(run.snapshot);
  const ask = reason ? t.agent.prompt[reason](a.evidence)
    : next.kind === "stop" && next.folder ? t.agent.prompt.review(a.evidence) : t.agent.prompt.failed(a.evidence, log);
  const noHub = a.viaHub ? "" : `<p class="mut">${esc(t.agent.noHub)}</p>` +
    `<pre>cd ${esc(a.repo)}\nln -s ~/www/wt-bro .wt-bro\n.wt-bro/wt init</pre>`;
  // Folded: read once, then in the way. Its id keeps it open across reloads once you open it.
  return `<details class="agent-box" id="agent-box"><summary>${esc(t.agent.title)}</summary>` +
    `<p>${esc(t.agent.openIn)} <code>${esc(a.dir)}</code></p>` +
    `<p>${esc(t.agent.evidence)} <code>${esc(a.evidence)}</code></p>` +
    `<p class="mut">${esc(t.agent.ask)}</p><pre class="prompt">${esc(ask)}</pre>${noHub}</details>`;
}

function logList(run: v.RunSource, t: Text, links: Links): string {
  if (!run.logs?.length) return "";
  const key = run.snapshot.meta.get("KEY") || basename(run.dir);
  return `<h2>${esc(t.logs)}</h2><p class="mut">${esc(t.logsNote)}</p><div class="logs">` +
    run.logs.map((n) => `<a class="pick" href="${esc(links.log(key, run.dir, n))}">${esc(n)}</a>`).join(" ") + `</div>`;
}

/** One log, whole but for its colours: served live, so it grows as the step writes it. */
export function logPage(key: string, name: string, log: string, t: Text, links: Links): string {
  const body = `<a class="back" href="${esc(links.run(key, ""))}">← ${esc(key)}</a>` +
    `<h1>${esc(name)}</h1><p class="mut">${esc(t.logLive)}</p><pre class="log">${esc(log.replace(LOG_COLOUR, ""))}</pre>`;
  return page(t, `${name} · ${key} · rei-relay`, body);
}

// The step that was refused before it started, and why: no step ran since, so it is the news.
function refusedLine(run: v.RunSource, t: Text): string {
  const [count = "", step = "", message = ""] = run.read("refused.txt").replace(/\n$/, "").split("\t");
  if (!step || Number(count) !== run.snapshot.steps.length) return "";
  return `<div class="state bad">${esc(t.refused(step, message))}</div>`;
}

// Always on top while a step runs: a run waiting on a slow agent looks the same as a stuck one.
function moving(run: v.RunSource, t: Text, startedHere: boolean): string {
  if (!run.busy && !startedHere) return "";
  return `<div class="running"><span class="spin"></span>${esc(t.running(v.movingStep(run.snapshot) ?? "…"))}</div>`;
}

function header(run: v.RunSource, rs: readonly v.Row[], t: Text, links: Links, c?: Controls): string {
  const startedHere = c?.running ?? false;
  const { meta } = run.snapshot;
  const m = (k: string) => meta.get(k) ?? "";
  const last = rs.at(-1);
  const [cls, state] = v.stateOf(run.snapshot, t);
  const back = links.index();
  return (back ? `<a class="back" href="${esc(back)}">← ${esc(t.allRuns)}</a><br>` : "") +
    `<div class="eyebrow ${cls}"><span class="dot"></span>rei-relay · report</div>` +
    `<h1>${esc(m("KEY") || basename(run.dir))}</h1>` +
    `<div class="sub">${esc(basename(m("REPO")))} · ${t.base} ${esc(m("BASE") || "?")}` +
    (m("BASE_SHA") ? ` @ <code>${esc(m("BASE_SHA").slice(0, 7))}</code>` : "") +
    (m("WORKFLOW") ? ` · workflow <code>${esc(m("WORKFLOW"))}</code>` : "") +
    (last ? ` · ${t.lastStep} ${esc(last.step)} ${pill(resultCls(last.result), last.result)}` : "") + `</div>` +
    whereLine(m("REPO"), run.where, t) +
    moving(run, t, startedHere) +
    // While a step runs, the last failure is old news: the step may pass this time. The history
    // keeps it; a new failure shows here again once the step stops.
    (run.busy || startedHere ? "" : `<div class="state ${cls}">${esc(state)}</div>`) +
    (run.folderChanged && !(run.busy || startedHere) ? `<div class="state warn">${esc(t.folderChanged(run.folderChanged, `rei-relay retake ${m("KEY") || basename(run.dir)}`))}</div>` : "") +
    (run.editedOutside?.length ? `<div class="state warn">${esc(t.editedOutside(run.editedOutside.join(", ")))}</div>` : "") +
    (run.busy || startedHere ? "" : refusedLine(run, t) + why(run, t, links)) + help(run, t) + (run.busy || startedHere ? "" : agentBox(run, t)) +
    (run.unchecked ? `<div class="state bad">${esc(t.unchecked)}</div>` : "") +
    stageBar(run, t, c);
}




const GATE_FILE: Record<string, string> = { task: "TASK.md", plan: "PLAN.md" };

// The buttons: drawn here, wired by the page's script, decided by app/actions.ts.
function controls(c: Controls, t: Text): string {
  return gateControls(c, t) + (c.paired && !c.running ? retakeBox(c, t) : "");
}

// A review judges one take of the folder: after a fix there, the same run takes it again.
function retakeBox(c: Controls, t: Text): string {
  if (!c.retake) return "";
  return `<div class="controls retake" data-key="${esc(c.key)}"><p class="mut">${esc(t.controls.retakeNote(c.retake))}</p>` +
    `<button data-action="retake" class="secondary">${esc(t.controls.retake)}</button><div class="msg"></div></div>`;
}

function gateControls(c: Controls, t: Text): string {
  const k = `data-key="${esc(c.key)}"`;
  if (!c.paired) return pairingBox(t.controls.pairNote, t.controls.pairPlaceholder, t.controls.pair, c.key);
  if (c.running) return `<div class="controls" ${k}><p class="warn">${esc(t.controls.running)}</p></div>`;
  if (c.canRun) {
    return `<div class="controls" ${k}><button data-action="run">${esc(t.controls.run)}</button>` +
      `<p class="mut">${esc(t.controls.runNote)}</p><div class="msg"></div></div>`;
  }
  if (c.approve) {
    const { gate, hash } = c.approve;
    return `<div class="controls" ${k}><label for="approve-key">${esc(t.controls.approveKey)}</label>` +
      `<input id="approve-key" autocomplete="off" placeholder="${esc(c.key)}"> ` +
      `<button data-action="approve" data-gate="${esc(gate)}" data-hash="${esc(hash)}">` +
      `${esc(t.controls.approve(gate))}</button><p class="mut">${esc(t.controls.approveNote(GATE_FILE[gate] ?? ""))}</p>` +
      `<div class="msg"></div></div>`;
  }
  return "";
}

// Edit and save, for the documents you may change now: the text as it is, in a hidden box the
// page's script shows. Escaped like everything else: a textarea shows a tag, it doesn't run it.
function editor(c: Controls | undefined, file: string | undefined, content: string, t: Text, label = t.controls.edit): string {
  const e = c?.editable?.find((x) => x.file === file);
  if (!e || !c) return "";
  return `<div class="controls editor" data-key="${esc(c.key)}" data-file="${esc(e.file)}" data-hash="${esc(e.hash)}">` +
    `<textarea class="raw" hidden>${esc(content)}</textarea>` +
    `<button data-action="edit">${esc(label)}</button>` +
    `<button data-action="save" hidden>${esc(t.controls.save)}</button>` +
    `<button data-action="cancel" class="secondary" hidden>${esc(t.controls.cancel)}</button>` +
    `<div class="msg"></div></div>`;
}

// The documents go in their tab, the change (the diff, and what verify said of it) in another.
function evidence(run: v.RunSource, t: Text, kind: "docs" | "change", open?: string, c?: Controls): string {
  const log = run.read("verify.log");
  const verify = (run.read("verify-summary.txt") || (log ? log.split("\n").slice(-25).join("\n") : "")).replace(LOG_COLOUR, "");
  const extraAudits = run.files.filter((f) => /^AUDIT-.+\.md$/.test(f));
  const items: [string, string | undefined, string?][] = kind === "change"
    ? [[t.ev.diff, "change.diff"], [t.ev.verify, undefined, verify]]
    : [
      [t.ev.task, "TASK.md"], [t.ev.source, "SOURCE.md"], [t.ev.analysis, "ANALYSIS.md"], [t.ev.plan, "PLAN.md"],
      [t.ev.implement, "IMPLEMENT.md"], [t.ev.fix, "FIX.md"], [t.ev.audit, "AUDIT.md"],
      ...extraAudits.map((f): [string, string] => [t.ev.earlierAudit(f), f]),
      [t.ev.notes, "NOTES.md"],
    ];
  let out = "";
  for (const [label, file, given] of items) {
    const content = given ?? (file ? run.read(file) : "");
    if (!content.trim()) continue;
    // Markdown is shown rendered; the diff and verify's output stay monospaced, as written.
    const shown = file === "change.diff" ? renderDiff(content)
      : file?.endsWith(".md") ? `<div class="md">${renderMarkdown(content)}</div>`
      : `<pre>${esc(content)}</pre>`;
    const id = file ? `ev-${file}` : "ev-verify";
    out += `<details id="${esc(id)}"${file && file === open ? " open" : ""}><summary>${esc(label)}${file ? ` <span class="mut">${esc(file)}</span>` : ""}</summary>` +
      `${shown}${editor(c, file, content, t)}</details>`;
  }
  return out;
}

const TABS = ["summary", "docs", "change", "history"] as const;
type Tab = (typeof TABS)[number];

// What is looked up, in tabs under what to do now: the page ran ten screens down. Without the
// script (a report.html opened from disk) every tab shows, one under the other, as before.
function tabs(run: v.RunSource, rs: readonly v.Row[], t: Text, links: Links, c?: Controls): string {
  const open = c?.approve ? GATE_FILE[c.approve.gate] : undefined;
  const first = v.firstTab(run.snapshot);
  const changed = run.read("changed-files.txt").split("\n").filter(Boolean).length;
  const editing = (c?.editable ?? []).some((e) => e.file !== "NOTES.md");
  const failing = v.notPassedNow(rs);
  // A mark when a tab holds something to look at: a document that is yours now, the change, a failure.
  const mark: Record<Tab, string> = {
    summary: "", docs: editing || open ? `<span class="tab-mark warn">●</span>` : "",
    change: changed ? `<span class="tab-mark">${changed}</span>` : "", history: failing ? `<span class="tab-mark bad">${failing}</span>` : "",
  };
  const body: Record<Tab, string> = {
    summary: tiles(rs, t) + criteriaTable(run, t) + scopeTable(run, t, c),
    docs: evidence(run, t, "docs", open, c) || `<p class="mut">${esc(t.tabs.empty)}</p>`,
    change: evidence(run, t, "change", open, c) || `<p class="mut">${esc(t.tabs.empty)}</p>`,
    history: stepsTable(rs, t) + logList(run, t, links),
  };
  return `<nav class="tabs" role="tablist">` +
    TABS.map((id) => `<a class="tab${id === first ? " sel" : ""}" href="#tab-${id}" data-tab="${id}" role="tab">${esc(t.tabs[id])}${mark[id]}</a>`).join("") +
    `</nav>` +
    TABS.map((id) => `<section class="tab-panel${id === first ? " on" : ""}" id="tab-${id}" data-tab="${id}" data-first="${first}" role="tabpanel">` +
      `<h2 class="tab-title">${esc(t.tabs[id])}</h2>${body[id]}</section>`).join("");
}

export function runPage(run: v.RunSource, t: Text, links: Links, c?: Controls): string {
  const rs = v.rows(run.snapshot);
  const body = header(run, rs, t, links, c) + (c ? controls(c, t) : "") + tabs(run, rs, t, links, c) +
    `<p class="mut">${links.live ? t.footerLive : t.footer}</p>`;
  return page(t, `${run.snapshot.meta.get("KEY") ?? "run"} · rei-relay`, body);
}
