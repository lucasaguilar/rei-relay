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
  // A workflow that reviews a branch is what "review a branch" picks: the list keeps those that work.
  const workflows = f.workflows.filter((w) => !w.needsBranch)
    .map((w) => `<option value="${esc(w.name)}"${w.name === "full" ? " selected" : ""}>${esc(w.name)} · ${esc(w.description)}</option>`).join("");
  const folders = f.folders.map((x) => `<option data-repo="${esc(x.repo)}" value="${esc(x.folder)}">${esc(x.folder)}</option>`).join("");
  const kinds = (["task", "working", "branch"] as const).map((k) => `<option value="${k}">${esc(n.kinds[k])}</option>`).join("");
  // Each field says which kinds it belongs to; the page's script shows only those.
  const group = (kinds: string, html: string) => `<span class="nr-group" data-for="${kinds}">${html}</span>`;
  return `<h2>${esc(n.title)}</h2><div class="controls new-run">` +
    `<label for="nr-kind">${esc(n.what)}</label><select id="nr-kind">${kinds}</select><br>` +
    `<label for="nr-key">${esc(n.key)}</label><input id="nr-key" autocomplete="off" placeholder="REI-123">` +
    `<label for="nr-repo">${esc(n.repo)}</label><select id="nr-repo">${repos}</select>` +
    addRepo +
    group("task", `<label for="nr-workflow">workflow</label><select id="nr-workflow">${workflows}</select>`) +
    group("working", `<label for="nr-folder">${esc(n.folder)}</label><select id="nr-folder">${folders}</select>`) +
    group("branch", `<label for="nr-branch">${esc(n.branch)}</label><input id="nr-branch" autocomplete="off" placeholder="${esc(n.branchHint)}">`) +
    group("working branch", `<label for="nr-base">${esc(n.base)}</label><input id="nr-base" autocomplete="off" data-working="${esc(n.baseWorking)}" data-branch="${esc(n.baseBranch)}">`) +
    `<textarea id="nr-text" placeholder="${esc(n.textHint)}" data-task="${esc(n.textHint)}" data-review="${esc(n.reviewHint)}"></textarea>` +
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
