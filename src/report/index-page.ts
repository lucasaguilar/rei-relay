// The page that lists every run, with where each one stands.

import { basename } from "../domain/config.js";
import { esc } from "./markdown.js";
import { fmtSecs, page, pill, resultCls, type Links } from "./page.js";
import type { Text } from "./text.js";
import * as v from "./view.js";

export function indexPage(runs: readonly { key: string; run: v.RunSource }[], t: Text, links: Links): string {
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
  if (links.live) body += `<p class="mut">${t.footerLive}</p>`;
  return page(t, t.runs, body);
}
