// rei-relay report: one static HTML page per run, and an index of every run.
//
// Read-only: it never runs a step or changes a run. Every piece of text in a run was written by an
// agent or came from a ticket, so all of it is escaped before it reaches the page: a ticket that
// contains <script> must show the tag, not run it.
//
// Usage: node report.mjs run <run-dir>
//        node report.mjs index <out.html>   (reads "<key>\t<run-dir>" lines on stdin)
import fs from "node:fs";
import path from "node:path";
import { esc, renderMarkdown, renderDiff, inlineMarkdown } from "./markdown.mjs";
import { text } from "./report-text.mjs";

// The page's own words; RELAY_LANG picks them (en by default). What agents wrote is not translated.
const T = text(process.env.RELAY_LANG);
const read = (dir, f) => {
  try { return fs.readFileSync(path.join(dir, f), "utf8"); } catch { return ""; }
};
const meta = (dir) =>
  Object.fromEntries(read(dir, "meta").split("\n").filter(Boolean).map((l) => {
    const i = l.indexOf("=");
    return [l.slice(0, i), l.slice(i + 1)];
  }));

// Who acts in each step. The agents come from the run's meta (AGENT_<STEP>, fixed when the run
// started); runs from before that use the old fixed split. relay's own checks and your approvals
// are not agents.
const DEFAULT_AGENT = { intake: "rei", analyze: "rei", audit: "rei", plan: "claude", implement: "claude", fix: "claude" };
const actorOf = (step, m) => {
  if (step.startsWith("approve")) return "you";
  if (!(step in DEFAULT_AGENT)) return "relay";
  return m[`AGENT_${step.toUpperCase()}`] || DEFAULT_AGENT[step];
};
// Colour classes exist for the built-in actors; any other agent is a custom one.
const actorCls = (a) => (["rei", "claude", "relay", "you"].includes(a) ? `a-${a}` : "a-custom");
const actorLabel = (a) => ({ rei: "REI", claude: "Claude" })[a] ?? a;
const agentsIn = (st) => [...new Set(st.map((s) => s.actor).filter((a) => a !== "relay" && a !== "you"))];

function steps(dir) {
  const m = meta(dir);
  const rows = read(dir, "steps.tsv").split("\n").filter(Boolean).map((l) => {
    const [at, step, result, seconds, detail] = l.split("\t");
    return { at, step, result, seconds: Number(seconds) || 0, detail: detail ?? "", actor: actorOf(step, m) };
  });
  // A step that ran again later is history: its result and its advice no longer apply.
  rows.forEach((r, i) => { r.supersededBy = rows.slice(i + 1).find((x) => x.step === r.step); });
  return rows;
}

const hhmm = (at) => (at ?? "").slice(11, 16);
const exists = (dir, f) => fs.existsSync(path.join(dir, f));

// What the run is waiting for, in the words the person needs: the first thing that blocks, or
// that nothing does. Mirrors src/domain/next-step.ts by hand; it does not decide anything. (A copy: it goes when the report moves into src/.)
function currentState(dir, st) {
  const latest = (step) => [...st].reverse().find((s) => s.step === step);
  const idx = (s) => (s ? st.indexOf(s) : -1);
  const lastCode = Math.max(idx(latest("implement")), idx(latest("fix")));
  const audit = latest("audit");
  const task = read(dir, "TASK.md");
  const ready = /^STATUS: ready/m.test(task) || exists(dir, "approved/task");
  const live = st.filter((s) => !s.supersededBy);
  const stuck = [...live].reverse().find((s) => s.result !== "pass");

  if (audit && audit.result === "pass" && idx(audit) > lastCode && lastCode >= 0)
    return ["ok", T.state.done];
  if (stuck) return ["bad", `${stuck.step} ${stuck.result}${stuck.detail ? `: ${stuck.detail}` : ""}`];
  if (latest("plan") && !exists(dir, "approved/plan")) return ["warn", T.state.approvePlan];
  if (latest("intake") && !ready) return ["warn", T.state.approveTask];
  const order = ["intake", "worktree", "analyze", "plan", "implement", "verify", "scope", "audit"];
  const next = order.find((s) => !latest(s) || latest(s).result !== "pass");
  const key = read(dir, "meta").match(/^KEY=(.*)$/m)?.[1] ?? "<KEY>";
  return ["warn", next ? T.state.next(`rei-relay run ${key}`) : T.state.nothing];
}

const plainCells = (line) => line.split("|").slice(1, -1).map((c) => c.trim());
const stripMd = (s) => s.replace(/\*\*/g, "").replace(/^[-*]\s*/, "").trim();

// The criteria as TASK.md states them: "- [ ] AC1: text".
function criteria(dir) {
  return [...read(dir, "TASK.md").matchAll(/^- \[[ x]\] AC(\d+):\s*(.*)$/gm)].map((m) => ({ n: m[1], text: m[2] }));
}

// The auditor's requirements table: rows whose first cell starts with ACn.
function auditRows(dir) {
  const rows = {};
  for (const line of read(dir, "AUDIT.md").split("\n")) {
    if (!line.startsWith("|")) continue;
    const cells = plainCells(line);
    const m = stripMd(cells[0] ?? "").match(/^AC\s*(\d+)/);
    if (m && !rows[m[1]]) rows[m[1]] = { met: cells[1] ?? "", where: cells.slice(2).join(" · ") };
  }
  return rows;
}

// The implementer's own line about each criterion, wherever it wrote it (a table or a list).
function claimFor(dir, n) {
  const re = new RegExp(`\\bAC${n}\\b`);
  const line = read(dir, "IMPLEMENT.md").split("\n").find((l) => re.test(l));
  if (!line) return "";
  const text = line.startsWith("|") ? plainCells(line).slice(1).join(" · ") : stripMd(line);
  return text.replace(new RegExp(`^AC${n}:?\\s*`), "");
}

// green: the auditor says met and nothing rests on a claim. amber: met but only on the
// implementer's word, or partly. red: not met, or the auditor never mentions it.
function verdict(met) {
  const m = met.toLowerCase();
  if (!m) return ["bad", T.notInAudit];
  if (/^no\b/.test(m)) return ["bad", met];
  if (/partly|report|claim|rests on|unverified/.test(m)) return ["warn", met];
  if (/^yes\b/.test(m)) return ["ok", met];
  return ["warn", met];
}

function planFiles(dir) {
  const plan = read(dir, "PLAN.md");
  const sec = plan.split(/^## /m).find((s) => s.startsWith("Files"));
  return sec ? [...new Set([...sec.matchAll(/`([^`]+)`/g)].map((m) => m[1].replace(/^\.\//, "")))] : [];
}

const fmtSecs = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

// The look of rei-ai.dev (its tokens, from assets/css/styles.css): dark, violet accent, mono labels.
const CSS = `
:root{--bg:#0c0a12;--bg-2:#110e19;--panel:#161222;--panel-2:#1c1729;--line:#2a2340;--line-2:#3a3157;
--text:#ece9f5;--muted:#9a93ad;--dim:#6b6480;--accent:#a78bfa;--accent-rgb:167 139 250;--pink:#f472b6;
--ok:#4ade80;--warn:#fbbf24;--err:#f87171;--cyan:#67e8f9;--well:#0e0b16;--code-text:#d9d4e7;--code-inline:#d8ccff;
--mono:ui-monospace,"SF Mono",SFMono-Regular,Menlo,"JetBrains Mono",Consolas,monospace;
--sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,"Helvetica Neue",Arial,sans-serif;--radius:12px}
*,*::before,*::after{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.6 var(--sans);-webkit-font-smoothing:antialiased}
body::before{content:"";position:fixed;inset:0;z-index:-1;background:
radial-gradient(900px 500px at 75% -10%,rgb(var(--accent-rgb)/.13),transparent 60%),
radial-gradient(700px 400px at 0% 30%,rgba(244,114,182,.05),transparent 60%),
radial-gradient(rgb(var(--accent-rgb)/.09) 1px,transparent 1px) 0 0/24px 24px}
main{width:min(1160px,100% - 40px);margin:0 auto;padding:40px 0 64px}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline;text-underline-offset:3px}
code,pre{font-family:var(--mono)}
:not(pre)>code{font-size:.86em;padding:.1em .4em;border-radius:6px;background:var(--panel-2);border:1px solid var(--line);color:var(--code-inline)}
.eyebrow{display:inline-flex;align-items:center;gap:8px;font:500 13px var(--mono);color:var(--accent);
border:1px solid var(--line-2);border-radius:999px;padding:5px 12px;background:rgb(var(--accent-rgb)/.06);margin-bottom:16px}
.eyebrow .dot{width:7px;height:7px;border-radius:50%;background:var(--accent);box-shadow:0 0 10px var(--accent)}
.eyebrow.ok .dot{background:var(--ok);box-shadow:0 0 10px var(--ok)}.eyebrow.warn .dot{background:var(--warn);box-shadow:0 0 10px var(--warn)}
.eyebrow.bad .dot{background:var(--err);box-shadow:0 0 10px var(--err)}
h1{font:700 clamp(28px,4vw,44px)/1.1 var(--sans);letter-spacing:-.025em;margin:0 0 8px}
h2{font:600 13px var(--mono);color:var(--accent);letter-spacing:.04em;margin:44px 0 12px;text-transform:lowercase}
h2::before{content:"// ";color:var(--dim)}
.sub{color:var(--muted);font:13px var(--mono)}
.state{margin-top:22px;padding:14px 18px;border-radius:var(--radius);font-weight:600;border:1px solid var(--line-2);
background:linear-gradient(180deg,var(--panel),var(--bg-2))}
.state.ok{border-color:rgb(74 222 128/.35);color:var(--ok)}.state.warn{border-color:rgb(251 191 36/.35);color:var(--warn)}
.state.bad{border-color:rgb(248 113 113/.35);color:var(--err)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px;margin-top:16px}
.tile{background:linear-gradient(180deg,var(--panel),var(--bg-2));border:1px solid var(--line);border-radius:var(--radius);padding:16px 18px}
.tile b{display:block;font:700 22px/1.2 var(--sans);letter-spacing:-.01em}.tile span{font:12px var(--mono);color:var(--dim)}
table{width:100%;border-collapse:separate;border-spacing:0;background:linear-gradient(180deg,var(--panel),var(--bg-2));
border:1px solid var(--line);border-radius:var(--radius);overflow:hidden}
th,td{text-align:left;vertical-align:top;padding:10px 14px;border-bottom:1px solid var(--line)}
tr:last-child td{border-bottom:0}
th{font:600 12px var(--mono);color:var(--dim);background:var(--panel-2)}
.pill{display:inline-block;padding:2px 9px;border-radius:999px;font:600 12px var(--mono);border:1px solid transparent}
.ok{color:var(--ok)}.warn{color:var(--warn)}.bad{color:var(--err)}
.pill.ok{background:rgb(74 222 128/.1);border-color:rgb(74 222 128/.3)}.pill.warn{background:rgb(251 191 36/.1);border-color:rgb(251 191 36/.3)}
.pill.bad{background:rgb(248 113 113/.1);border-color:rgb(248 113 113/.3)}
.actor{font:600 12px var(--mono)}.a-rei{color:var(--accent)}.a-claude{color:var(--warn)}.a-relay{color:var(--cyan)}.a-you{color:var(--pink)}.a-custom{color:var(--code-inline)}
tr.superseded td{opacity:.45}tr.superseded td.res .pill{text-decoration:line-through}
details{background:linear-gradient(180deg,var(--panel),var(--bg-2));border:1px solid var(--line);border-radius:var(--radius);padding:12px 16px;margin:10px 0;transition:border-color .2s}
details:hover,details[open]{border-color:var(--line-2)}
summary{cursor:pointer;font-weight:600}summary .mut{font:12px var(--mono);margin-left:6px}
pre{white-space:pre-wrap;word-break:break-word;background:var(--well);border:1px solid var(--line-2);border-radius:10px;
padding:14px 16px;margin:12px 0 0;max-height:560px;overflow:auto;font:12.5px/1.6 var(--mono);color:var(--code-text)}
pre.diff .da{color:var(--ok)}pre.diff .dd{color:var(--err)}pre.diff .dh{color:var(--accent);font-weight:600}
.md{padding:6px 2px 0;color:var(--text)}.md h3,.md h4,.md h5,.md h6{font:600 15px/1.3 var(--sans);margin:18px 0 6px}
.md p,.md ul,.md ol{margin:6px 0;color:var(--muted)}.md strong{color:var(--text)}.md li{margin:2px 0}
.md li.task{list-style:none;margin-left:-18px}.md table{margin:10px 0}.md pre code{background:none;border:0;padding:0}
.md blockquote{margin:8px 0;padding-left:12px;border-left:2px solid var(--accent);color:var(--muted)}
.md hr{border:0;height:1px;background:linear-gradient(90deg,transparent,var(--line-2),transparent)}
.mut{color:var(--muted)}td.mut,p.mut{font-size:13px}.where{margin-top:6px;font-size:13px}`;

const page = (title, body) =>
  `<!DOCTYPE html><html lang="${T.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
  `<title>${esc(title)}</title><style>${CSS}</style></head><body><main>${body}</main></body></html>\n`;

const pill = (cls, text) => `<span class="pill ${cls}">${esc(text)}</span>`;
const resultCls = (r) => (r === "pass" ? "ok" : r === "blocked" ? "warn" : "bad");

function runReport(dir) {
  const m = meta(dir);
  const st = steps(dir);
  const by = (a) => st.filter((s) => s.actor === a).reduce((t, s) => t + s.seconds, 0);
  const last = st.at(-1);

  const [stateCls, stateText] = currentState(dir, st);
  let body = `<div class="eyebrow ${stateCls}"><span class="dot"></span>rei-relay · report</div>`;
  body += `<h1>${esc(m.KEY ?? path.basename(dir))}</h1>`;
  body += `<div class="sub">${esc(path.basename(m.REPO ?? ""))} · ${T.base} ${esc(m.BASE ?? "?")}` +
    `${m.BASE_SHA ? ` @ <code>${esc(m.BASE_SHA.slice(0, 7))}</code>` : ""}` +
    `${m.WORKFLOW ? ` · workflow <code>${esc(m.WORKFLOW)}</code>` : ""}` +
    `${last ? ` · ${T.lastStep} ${esc(last.step)} ${pill(resultCls(last.result), last.result)}` : ""}</div>`;
  body += `<div class="state ${stateCls}">${esc(stateText)}</div>`;
  body += `<div class="tiles">` +
    [...agentsIn(st).map((a) => [a, actorLabel(a)]), ["relay", T.checks]]
      .map(([a, label]) => `<div class="tile"><b class="${actorCls(a)}">${fmtSecs(by(a))}</b><span>${esc(label)}</span></div>`).join("") +
    `<div class="tile"><b class="a-you">${st.filter((s) => s.actor === "you").length}</b><span>${T.yourApprovals}</span></div>` +
    `<div class="tile"><b>${st.filter((s) => s.result !== "pass" && !s.supersededBy).length}</b><span>${T.notPassedNow}</span></div></div>`;

  // The criteria matrix: what the task asked, what the auditor found, what the implementer claims.
  const audit = auditRows(dir);
  const crit = criteria(dir);
  body += `<h2>${T.criteria}</h2><table><tr><th>AC</th><th>${T.criterion}</th><th>${T.auditor}</th><th>${T.implementerSays}</th></tr>`;
  for (const c of crit) {
    const a = audit[c.n] ?? { met: "", where: "" };
    const [cls, label] = verdict(a.met);
    body += `<tr><td><b>AC${esc(c.n)}</b></td><td>${inlineMarkdown(c.text)}</td>` +
      `<td>${pill(cls, label)}${a.where ? `<div class="mut where">${inlineMarkdown(a.where)}</div>` : ""}</td>` +
      `<td class="mut">${inlineMarkdown(claimFor(dir, c.n)) || "—"}</td></tr>`;
  }
  if (!crit.length) body += `<tr><td colspan="4" class="mut">${T.noCriteria}</td></tr>`;
  body += `</table><p class="mut">${T.criteriaNote}</p>`;

  // Scope: the plan's files against what changed.
  const planned = planFiles(dir);
  const changed = read(dir, "changed-files.txt").split("\n").filter(Boolean);
  const all = [...new Set([...planned, ...changed])].sort();
  body += `<h2>${T.scope}</h2><table><tr><th>${T.file}</th><th>${T.inPlan}</th><th>${T.changed}</th></tr>`;
  for (const f of all) {
    const p = planned.includes(f), c = changed.includes(f);
    body += `<tr class="scope-row"><td><code>${esc(f)}</code></td><td>${p ? T.yes : pill("bad", T.no)}</td>` +
      `<td>${c ? T.yes : p ? pill("warn", T.notChanged) : ""}</td></tr>`;
  }
  if (!all.length) body += `<tr class="scope-row"><td colspan="3" class="mut">${T.noScope}</td></tr>`;
  body += `</table>`;

  body += `<h2>${T.steps}</h2><table><tr><th>${T.when}</th><th>${T.step}</th><th>${T.who}</th><th>${T.result}</th><th>${T.time}</th><th>${T.detail}</th></tr>`;
  for (const s of st) {
    const old = s.supersededBy;
    body += `<tr${old ? ' class="superseded"' : ""}><td class="mut">${esc(s.at.replace("T", " ").replace("Z", ""))}</td><td>${esc(s.step)}</td>` +
      `<td><span class="actor ${actorCls(s.actor)}">${esc(s.actor)}</span></td><td class="res">${pill(resultCls(s.result), s.result)}</td>` +
      `<td>${fmtSecs(s.seconds)}</td><td class="mut">${old ? esc(T.superseded(hhmm(old.at))) : esc(s.detail)}</td></tr>`;
  }
  body += `</table>`;

  const verify = read(dir, "verify-summary.txt") || (read(dir, "verify.log") ? read(dir, "verify.log").split("\n").slice(-25).join("\n") : "");
  const extraAudits = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^AUDIT-.+\.md$/.test(f)).sort() : [];
  const evidence = [
    [T.ev.task, "TASK.md"], [T.ev.source, "SOURCE.md"], [T.ev.analysis, "ANALYSIS.md"], [T.ev.plan, "PLAN.md"],
    [T.ev.implement, "IMPLEMENT.md"], [T.ev.fix, "FIX.md"],
    [T.ev.verify, null, verify], [T.ev.audit, "AUDIT.md"],
    ...extraAudits.map((f) => [T.ev.earlierAudit(f), f]),
    [T.ev.notes, "NOTES.md"], [T.ev.diff, "change.diff"],
  ];
  body += `<h2>${T.evidence}</h2>`;
  for (const [label, file, text] of evidence) {
    const content = text ?? read(dir, file);
    if (!content.trim()) continue;
    // Markdown is shown rendered; the diff and verify's output stay monospaced, as written.
    const shown = file === "change.diff" ? renderDiff(content)
      : file && file.endsWith(".md") ? `<div class="md">${renderMarkdown(content)}</div>`
      : `<pre>${esc(content)}</pre>`;
    body += `<details><summary>${esc(label)}${file ? ` <span class="mut">${esc(file)}</span>` : ""}</summary>${shown}</details>`;
  }
  body += `<p class="mut">${T.footer}</p>`;
  return page(`${m.KEY ?? "run"} · rei-relay`, body);
}

function indexReport(lines) {
  let body = `<div class="eyebrow"><span class="dot"></span>rei-relay · runs</div><h1>${T.runs}</h1><div class="sub">${T.runCount(lines.length)}</div>`;
  body += `<table><tr><th>${T.run}</th><th>${T.repo}</th><th>${T.lastStep}</th><th>${T.agents}</th>` +
    `<th>${T.yourApprovals}</th><th>${T.notPassedNow}</th><th>${T.stateCol}</th></tr>`;
  for (const [key, dir] of lines) {
    const st = steps(dir), m = meta(dir), last = st.at(-1);
    const by = (a) => fmtSecs(st.filter((s) => s.actor === a).reduce((t, s) => t + s.seconds, 0));
    const agents = agentsIn(st).map((a) => `<span class="actor ${actorCls(a)}">${esc(a)}</span> ${by(a)}`).join(" · ");
    body += `<tr><td><a href="${esc("file://" + path.join(dir, "report.html"))}">${esc(key)}</a></td>` +
      `<td>${esc(path.basename(m.REPO ?? ""))}</td>` +
      `<td>${last ? `${esc(last.step)} ${pill(resultCls(last.result), last.result)}` : "—"}</td>` +
      `<td>${agents || "—"}</td><td>${st.filter((s) => s.actor === "you").length}</td>` +
      `<td>${st.filter((s) => s.result !== "pass" && !s.supersededBy).length}</td>` +
      `<td>${(([c, t]) => pill(c, t.length > 60 ? t.slice(0, 57) + "…" : t))(currentState(dir, st))}</td></tr>`;
  }
  return page(T.runs, body + `</table>`);
}

const [mode, arg] = process.argv.slice(2);
if (mode === "run") {
  fs.writeFileSync(path.join(arg, "report.html"), runReport(arg));
  console.log(path.join(arg, "report.html"));
} else if (mode === "index") {
  const lines = fs.readFileSync(0, "utf8").split("\n").filter(Boolean).map((l) => l.split("\t"));
  for (const [, dir] of lines) fs.writeFileSync(path.join(dir, "report.html"), runReport(dir));
  fs.mkdirSync(path.dirname(arg), { recursive: true });
  fs.writeFileSync(arg, indexReport(lines));
  console.log(arg);
} else {
  console.error("usage: report.mjs run <run-dir> | index <out.html>");
  process.exit(1);
}
