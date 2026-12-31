// The run's tables: criteria against the audit, the plan's files against the change, the steps,
// and the run in four numbers. Shown in the page's tabs; split from run-page.ts to keep it short.

import { inlineMarkdown, esc } from "./markdown.js";
import { acceptedOutside, outsideReasons } from "../domain/scope-decisions.js";
import { fmtSecs, pill, resultCls, type Controls } from "./page.js";
import type { Text } from "./text.js";
import * as v from "./view.js";

const hhmm = (at: string): string => at.slice(11, 16);

// Time per agent, your approvals, and what has not passed now: the run in four numbers.
export function tiles(rs: readonly v.Row[], t: Text): string {
  return `<div class="tiles">` +
    [...v.agentsIn(rs).map((a) => [a, v.actorLabel(a)] as const), ["relay", t.checks] as const]
      .map(([a, label]) => `<div class="tile"><b class="${v.actorCls(a)}">${fmtSecs(v.secondsBy(rs, a))}</b><span>${esc(label)}</span></div>`)
      .join("") +
    `<div class="tile"><b class="a-you">${v.approvals(rs)}</b><span>${t.yourApprovals}</span></div>` +
    `<div class="tile"><b>${v.notPassedNow(rs)}</b><span>${t.notPassedNow}</span></div></div>`;
}

// What the task asked, what the auditor found, and what the implementer claims, side by side.
export function criteriaTable(run: v.RunSource, t: Text): string {
  const audit = v.auditRows(run.read("AUDIT.md"));
  const crit = v.criteria(run.read("TASK.md"));
  let out = `<h2>${t.criteria}</h2><table><tr><th>AC</th><th>${t.criterion}</th><th>${t.auditor}</th><th>${t.implementerSays}</th></tr>`;
  for (const c of crit) {
    const a = audit[c.n] ?? { met: "", where: "" };
    const [cls, label] = v.verdict(a.met, t);
    out += `<tr><td><b>AC${esc(c.n)}</b></td><td>${inlineMarkdown(c.text)}</td>` +
      `<td>${pill(cls, label)}${a.where ? `<div class="mut where">${inlineMarkdown(a.where)}</div>` : ""}</td>` +
      `<td class="mut">${inlineMarkdown(v.claimFor(run.read("IMPLEMENT.md"), c.n)) || "—"}</td></tr>`;
  }
  if (!crit.length) out += `<tr><td colspan="4" class="mut">${t.noCriteria}</td></tr>`;
  return `${out}</table><p class="mut">${t.criteriaNote}</p>`;
}

// A file outside the plan, waiting for you: accept it with a reason, or revert it to the base.
function decide(c: Controls, file: string, t: Text): string {
  return `<div class="controls scope-decide" data-key="${esc(c.key)}" data-file="${esc(file)}">` +
    `<input class="why" autocomplete="off" placeholder="${esc(t.scopeDecide.why)}"> ` +
    `<button data-action="accept-scope">${esc(t.scopeDecide.accept)}</button>` +
    `<button data-action="revert" class="secondary">${esc(t.scopeDecide.revert)}</button><div class="msg"></div></div>`;
}

// The plan's files against what changed. Outside the plan: what the implementer said, what you
// decided, or the buttons to decide.
export function scopeTable(run: v.RunSource, t: Text, c?: Controls): string {
  const said = outsideReasons(run.read("FIX.md") + "\n" + run.read("IMPLEMENT.md"));
  const accepted = acceptedOutside(run.snapshot.steps);
  const planned = v.planFiles(run.read("PLAN.md"));
  const changed = run.read("changed-files.txt").split("\n").filter(Boolean);
  const all = [...new Set([...planned, ...changed])].sort();
  let out = `<h2 id="scope">${t.scope}</h2><table><tr><th>${t.file}</th><th>${t.inPlan}</th><th>${t.changed}</th></tr>`;
  for (const f of all) {
    const p = planned.includes(f);
    const ch = changed.includes(f);
    const ok = accepted.get(f);
    const why = said.get(f);
    const outside = p ? t.yes
      : ok !== undefined ? `${pill("ok", t.scopeDecide.accepted)}<div class="mut where">${esc(ok)}</div>`
      : pill("bad", t.no) + (why ? `<div class="mut where">${esc(t.scopeDecide.said)} ${esc(why)}</div>` : "") +
        (c?.scope?.includes(f) ? decide(c, f, t) : "");
    out += `<tr class="scope-row"><td><code>${esc(f)}</code></td><td>${outside}</td>` +
      `<td>${ch ? t.yes : p ? pill("warn", t.notChanged) : ""}</td></tr>`;
  }
  if (!all.length) out += `<tr class="scope-row"><td colspan="3" class="mut">${t.noScope}</td></tr>`;
  return `${out}</table>`;
}

export function stepsTable(rs: readonly v.Row[], t: Text): string {
  let out = `<h2>${t.steps}</h2><table><tr><th>${t.when}</th><th>${t.step}</th><th>${t.who}</th>` +
    `<th>${t.result}</th><th>${t.time}</th><th>${t.detail}</th></tr>`;
  for (const r of rs) {
    const old = r.supersededBy;
    out += `<tr${old ? ' class="superseded"' : ""}><td class="mut">${esc(r.at.replace("T", " ").replace("Z", ""))}</td>` +
      `<td>${esc(r.step)}</td><td><span class="actor ${v.actorCls(r.actor)}">${esc(r.actor)}</span></td>` +
      `<td class="res">${pill(resultCls(r.result), r.result)}</td><td>${fmtSecs(r.seconds)}</td>` +
      `<td class="mut">${esc(old ? t.superseded(hhmm(old.at)) : r.detail)}</td></tr>`;
  }
  return `${out}</table>`;
}
