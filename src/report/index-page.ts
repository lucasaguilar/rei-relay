// The page that lists every run, with where each one stands.

import { basename } from "../domain/config.js";
import { esc } from "./markdown.js";
import { fmtSecs, page, pairingBox, pill, resultCls, type Links, type NewRunForm } from "./page.js";
import type { Text } from "./text.js";
import * as v from "./view.js";

// A new run: the task pasted, the repo and workflow picked from lists. Wired by the page's script.
function newRunBox(f: NewRunForm, t: Text): string {
  const n = t.newRun;
  if (!f.paired) return pairingBox(t.controls.pairNote, t.controls.pairPlaceholder, t.controls.pair);
  const suggestions = f.suggestions.map((r) => `<option value="${esc(r)}">`).join("");
  const addRepo = `<div class="add-repo"><label for="nr-add">${esc(n.addRepo)}</label>` +
    `<input id="nr-add" list="nr-suggest" autocomplete="off" placeholder="~/www/my-project">` +
    `<datalist id="nr-suggest">${suggestions}</datalist><button data-action="add-repo">${esc(n.add)}</button></div>`;
  if (!f.repos.length) return `<h2>${esc(n.title)}</h2><div class="controls"><p class="mut">${esc(n.noRepos)}</p>${addRepo}<div class="msg"></div></div>`;
  const repos = f.repos.map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join("");
  const workflows = f.workflows
    .map((w) => `<option value="${esc(w.name)}"${w.name === "full" ? " selected" : ""}${w.needsBranch ? ' data-branch="1"' : ""}>` +
      `${esc(w.name)} · ${esc(w.description)}</option>`).join("");
  return `<h2>${esc(n.title)}</h2><div class="controls new-run">` +
    `<label for="nr-key">${esc(n.key)}</label><input id="nr-key" autocomplete="off" placeholder="REI-123">` +
    `<label for="nr-repo">${esc(n.repo)}</label><select id="nr-repo">${repos}</select>` +
    addRepo + `<label for="nr-workflow">workflow</label><select id="nr-workflow">${workflows}</select>` +
    `<label for="nr-branch">${esc(n.branch)}</label><input id="nr-branch" autocomplete="off" placeholder="${esc(n.branchHint)}">` +
    `<textarea id="nr-text" placeholder="${esc(n.textHint)}"></textarea>` +
    `<button data-action="new">${esc(n.create)}</button><p class="mut">${esc(n.note)}</p><div class="msg"></div></div>`;
}

export function indexPage(runs: readonly { key: string; run: v.RunSource }[], t: Text, links: Links, form?: NewRunForm): string {
  let body = `<div class="eyebrow"><span class="dot"></span>rei-relay · runs</div><h1>${t.runs}</h1>` +
    `<div class="sub">${t.runCount(runs.length)}</div>` +
    `<table><tr><th>${t.run}</th><th>${t.repo}</th><th>${t.lastStep}</th><th>${t.agents}</th>` +
    `<th>${t.yourApprovals}</th><th>${t.notPassedNow}</th><th>${t.stateCol}</th></tr>`;
  for (const { key, run } of runs) {
    const rs = v.rows(run.snapshot);
    const last = rs.at(-1);
    const agents = v.agentsIn(rs)
      .map((a) => `<span class="actor ${v.actorCls(a)}">${esc(a)}</span> ${fmtSecs(v.secondsBy(rs, a))}`).join(" · ");
    const [cls, state] = v.stateOf(run.snapshot, t);
    body += `<tr><td><a href="${esc(links.run(key, run.dir))}">${esc(key)}</a></td>` +
      `<td>${esc(basename(run.snapshot.meta.get("REPO") ?? ""))}</td>` +
      `<td>${last ? `${esc(last.step)} ${pill(resultCls(last.result), last.result)}` : "—"}</td>` +
      `<td>${agents || "—"}</td><td>${v.approvals(rs)}</td><td>${v.notPassedNow(rs)}</td>` +
      `<td>${pill(cls, state.length > 60 ? `${state.slice(0, 57)}…` : state)}</td></tr>`;
  }
  body += `</table>`;
  if (form) body += newRunBox(form, t);
  if (links.live) body += `<p class="mut">${t.footerLive}</p>`;
  return page(t, t.runs, body);
}
