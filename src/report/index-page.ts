// The page that lists every run, with where each one stands.

import { basename } from "../domain/config.js";
import { esc } from "./markdown.js";
import { fmtSecs, page, pairingBox, pill, resultCls, type Links, type NewRunForm } from "./page.js";
import type { Text } from "./text.js";
import * as v from "./view.js";

// A new run, in the order a person thinks of it: the request, the folder, what to do. The folder's
// browser and the two actions are wired by the page's script, which asks serve what a folder holds.
function newRunBox(f: NewRunForm, t: Text): string {
  const n = t.newRun;
  if (!f.paired) return pairingBox(t.controls.pairNote, t.controls.pairPlaceholder, t.controls.pair);
  const short = (p: string) => (f.home && p.startsWith(`${f.home}/`) ? `~${p.slice(f.home.length)}` : p);
  const recent = f.recent.map((r) => `<button class="pick" data-action="pick" data-path="${esc(r)}">${esc(short(r))}</button>`).join("");
  const workflows = f.workflows
    .map((w) => `<option value="${esc(w.name)}"${w.name === "full" ? " selected" : ""}>${esc(w.name)} · ${esc(w.description)}</option>`).join("");
  return `<h2>${esc(n.title)}</h2><div class="controls new-run" data-text="${esc(JSON.stringify(n))}" data-home="${esc(f.home)}">` +
    `<div class="nr-step"><b>${esc(n.step1)}</b>` +
    `<textarea id="nr-text" placeholder="${esc(n.textHint)}"></textarea>` +
    `<label for="nr-key">${esc(n.key)}</label><input id="nr-key" autocomplete="off" placeholder="PROJ-123"> <span class="mut">${esc(n.keyHint)}</span></div>` +
    `<div class="nr-step"><b>${esc(n.step2)}</b>` +
    // The system's own window when serve can open one; else the page's browser, a folder at a time.
    (f.choose ? `<button data-action="choose">${esc(n.choose)}</button>` : "") +
    (recent ? `<div class="nr-recent"><span class="mut">${esc(n.recent)}:</span> ${recent}</div>` : "") +
    `<input id="nr-folder" autocomplete="off" placeholder="${esc(n.folderHint)}">` +
    (f.choose ? "" : `<button class="secondary" data-action="browse">${esc(n.browse)}</button>`) +
    `<div id="nr-browser" hidden></div><p id="nr-found" class="mut">${esc(n.pickFolder)}</p></div>` +
    `<div class="nr-step"><b>${esc(n.step3)}</b>` +
    // Two jobs, not two steps: side by side, each card says what it is for, then its one option
    // (a task always starts from the folder's own branch, so the base belongs to review alone).
    `<div class="nr-choices">` +
    `<div class="nr-choice review"><h3>${esc(n.reviewTitle)}</h3><p class="what">${esc(n.reviewWhat)}</p>` +
    `<p class="mut" id="nr-review-note"></p>` +
    // Filled with the base the folder's work is counted against, once a folder is picked.
    `<div class="nr-opt"><label for="nr-base">${esc(n.baseLabel)}</label><input id="nr-base" autocomplete="off" placeholder="main"></div>` +
    `<button data-action="new" data-do="review" disabled>${esc(n.review)}</button></div>` +
    `<div class="nr-choice do"><h3>${esc(n.doTitle)}</h3><p class="what">${esc(n.doWhat)}</p>` +
    `<p class="mut" id="nr-do-note"></p>` +
    `<div class="nr-opt"><label for="nr-workflow">${esc(n.workflowLabel)}</label><select id="nr-workflow">${workflows}</select></div>` +
    `<button data-action="new" data-do="do" disabled>${esc(n.doIt)}</button></div>` +
    `</div></div>` +
    `<p class="mut">${esc(n.note)}</p><div class="msg"></div></div>`;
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
