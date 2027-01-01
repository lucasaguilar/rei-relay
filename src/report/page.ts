// What every report page shares: the look, the frame, and the small pieces of markup.

import { esc } from "./markdown.js";
import type { Text } from "./text.js";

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
.where{margin-top:6px;color:var(--muted);font:12px var(--mono);overflow-wrap:anywhere}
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
.mut{color:var(--muted)}td.mut,p.mut{font-size:13px}.where{margin-top:6px;font-size:13px}
.back{display:inline-block;margin-bottom:18px;font:13px var(--mono)}
.stages{list-style:none;display:flex;flex-wrap:wrap;gap:6px;margin:14px 0 0;padding:0}
.stage{display:flex;flex-direction:column;min-width:92px;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--panel);font:12px var(--mono)}
.stage a{display:flex;flex-direction:column;color:inherit;text-decoration:none}.stage:hover{border-color:var(--line-2)}.stage-panel{display:none;position:relative;margin:8px 0 0;padding:10px 14px;border:1px solid var(--line-2);border-radius:var(--radius);background:var(--panel)}body:not(.js) .stage-panel:target,.stage-panel.open{display:block}.stage.sel{border-color:var(--accent);background:rgb(167 139 250/.08)}.stage-panel.open{border-color:var(--accent);animation:panel-in .18s ease-out}.stage-panel.closing{animation:panel-out .14s ease-in forwards}.stage-panel.still{animation:none}.stage-panel.open::before{content:"";position:absolute;top:-7px;left:var(--caret,40px);width:12px;height:12px;background:var(--panel);border-left:1px solid var(--accent);border-top:1px solid var(--accent);transform:rotate(45deg)}@keyframes panel-in{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}@keyframes panel-out{to{opacity:0;transform:translateY(-6px)}}@media (prefers-reduced-motion:reduce){.stage-panel.open,.stage-panel.closing{animation:none}}.stage-panel p{margin:4px 0}.stage-panel .close{position:absolute;right:12px;top:6px;text-decoration:none;color:var(--dim)}pre.cmd{user-select:all;margin:6px 0}.stage-panel .controls{border:0;padding:0;margin:8px 0 0;background:none}
.tabs{display:flex;gap:4px;margin:26px 0 0;border-bottom:1px solid var(--line-2)}.tab{padding:8px 14px;border:1px solid transparent;border-bottom:0;border-radius:10px 10px 0 0;color:var(--dim);text-decoration:none;font:600 13px var(--sans)}.tab:hover{color:var(--text)}.tab.sel{color:var(--text);border-color:var(--line-2);background:var(--panel);margin-bottom:-1px}.tab-mark{margin-left:6px;font:12px var(--mono);color:var(--dim)}.tab-mark.warn{color:var(--warn)}.tab-mark.bad{color:var(--err)}body:not(.js) .tabs{display:none}body.js .tab-panel{display:none}body.js .tab-panel.on{display:block}body.js .tab-title{display:none}
.stage b{font:600 13px var(--sans);color:var(--text)}.stage .who{margin-top:2px}.stage .mark{font-weight:700;color:var(--dim)}
.st-done{border-color:rgb(74 222 128/.35)}.st-done .mark{color:var(--ok)}
.st-failed{border-color:rgb(248 113 113/.5);background:rgb(248 113 113/.07)}.st-failed .mark{color:var(--err)}
.st-running{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent),0 0 14px rgb(var(--accent-rgb)/.35)}.st-running .mark{color:var(--accent)}
.st-waiting{border-color:var(--warn);background:rgb(251 191 36/.08)}.st-waiting .mark{color:var(--warn)}
.st-next{border-color:var(--line-2);border-style:dashed}.st-next .mark{color:var(--accent)}
.st-stale{opacity:.8;border-style:dashed}.st-stale .mark{color:var(--warn)}
.st-pending,.st-skipped{opacity:.45}
.controls{margin-top:14px;padding:14px 18px;border:1px solid var(--line-2);border-radius:var(--radius);background:var(--panel)}
.controls p{margin:8px 0 0;font-size:13px}.controls .msg{margin-top:8px;font:13px var(--mono);color:var(--err)}
.controls .msg:not(:empty){padding:8px 10px;border:1px solid var(--err);border-radius:8px;background:var(--well)}
button.busy{cursor:progress;opacity:.75}button.busy::after{content:"";display:inline-block;width:10px;height:10px;margin-left:8px;vertical-align:-1px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.running{display:flex;gap:10px;align-items:center;margin:10px 0;padding:10px 14px;border:1px solid var(--cyan);border-radius:var(--radius);color:var(--cyan);font-weight:600}
.agent-box{margin:10px 0;padding:12px 16px;border:1px solid var(--line-2);border-radius:var(--radius);background:var(--panel)}.scope-decide{border:0;padding:0;margin:6px 0 0;background:none}.scope-decide input{width:min(320px,100%);margin:0 6px 0 0}.scope-decide button{margin:0 6px 0 0}
.agent-box summary{cursor:pointer;font:600 14px var(--sans)}.agent-box p{margin:6px 0}
.agent-box pre.prompt{white-space:pre-wrap;user-select:all;cursor:text}
.spin{flex:none;width:12px;height:12px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:spin .8s linear infinite}
.controls button{font:600 14px var(--sans);color:var(--bg);background:var(--accent);border:0;border-radius:8px;padding:9px 16px;cursor:pointer}
.controls button:disabled{opacity:.5;cursor:wait}
.controls button.secondary{color:var(--text);background:var(--panel-2);border:1px solid var(--line-2);margin-left:6px}
.nr-step{padding:10px 0;border-bottom:1px solid var(--line-2)}.nr-step>b{display:block;margin-bottom:8px;font:600 14px var(--sans)}
[hidden]{display:none!important}
.why{margin:8px 0}.why pre{margin:6px 0;border-color:var(--err)}.logs a.pick{display:inline-block;font:12px var(--mono);margin:4px 4px 0 0;padding:4px 8px;border:1px solid var(--line-2);border-radius:6px}pre.log{white-space:pre-wrap;word-break:break-word}
.nr-recent{margin-top:8px}.nr-recent button.pick,#nr-browser button{font:12px var(--mono);color:var(--text);background:var(--panel-2);border:1px solid var(--line-2);border-radius:6px;padding:4px 8px;margin:4px 4px 0 0}
#nr-browser{margin-top:8px;max-height:260px;overflow:auto;padding:6px;border:1px solid var(--line-2);border-radius:8px;background:var(--well)}#nr-browser button.git{border-color:var(--accent)}
#nr-folder{width:min(560px,100%)}.nr-choices{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:4px}@media (max-width:760px){.nr-choices{grid-template-columns:1fr}}.nr-choice{display:flex;flex-direction:column;gap:8px;border:1px solid var(--line-2);border-radius:12px;padding:14px 16px;background:var(--well)}.nr-choice h3{margin:0;font:600 15px var(--sans);color:var(--text)}.nr-choice .what{margin:0;font-size:13px;color:var(--dim)}.nr-choice p{margin:0}.nr-choice button{align-self:flex-start;margin-top:auto}.nr-opt{margin-top:6px;font:12px var(--mono);color:var(--dim)}.nr-opt label{margin-right:6px}.controls details{margin-top:6px;font:12px var(--mono);color:var(--dim)}
.controls.editor{margin-top:12px}.controls.editor textarea{min-height:320px}
.controls textarea{display:block;width:100%;min-height:180px;font:13px/1.5 var(--mono);color:var(--text);background:var(--well);border:1px solid var(--line-2);border-radius:8px;padding:10px;margin:10px 0}
.controls select{font:14px var(--sans);color:var(--text);background:var(--well);border:1px solid var(--line-2);border-radius:8px;padding:8px;margin:10px 8px 0 0}
.controls label{display:inline-block;font:12px var(--mono);color:var(--dim);margin-right:4px}
.controls input{font:14px var(--mono);color:var(--text);background:var(--well);border:1px solid var(--line-2);border-radius:8px;padding:8px 10px;margin:10px 8px 0 0}`;

export const page = (t: Text, title: string, body: string): string =>
  `<!DOCTYPE html><html lang="${t.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
  `<title>${esc(title)}</title><style>${CSS}</style></head><body><main>${body}</main></body></html>\n`;

export const pill = (cls: string, text: string): string => `<span class="pill ${cls}">${esc(text)}</span>`;
export const resultCls = (r: string): string => (r === "pass" ? "ok" : r === "blocked" ? "warn" : "bad");
export const fmtSecs = (s: number): string => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

/** How a page reaches another: file links for the static report, routes for rei-relay serve. */
export interface Links {
  readonly live: boolean;
  run(key: string, dir: string): string;
  /** A log of the run: a live page from serve, the file itself in a static report. */
  log(key: string, dir: string, name: string): string;
  index(): string | undefined;
}

/** What a page served live can offer, as app/actions.ts decided it. Absent on a static report. */
export interface Controls {
  readonly key: string;
  /** This browser typed the pairing code serve printed at its terminal. */
  readonly paired: boolean;
  /** Something is moving the run now: a page's Run, a terminal, another serve. */
  readonly running: boolean;
  readonly canRun?: boolean;
  /** The documents you may edit now, each with a fingerprint of it as this page shows it. */
  readonly editable?: readonly { readonly file: string; readonly hash: string }[];
  /** The gate waiting for you, and a fingerprint of the file as this page shows it. */
  readonly approve?: { readonly gate: string; readonly hash: string };
  /** The steps you may run again now, and go on from: 'rei-relay run --from'. */
  readonly redo?: readonly string[];
  /** The files the last scope found outside the plan, waiting for you to accept or revert each. */
  readonly scope?: readonly string[];
  /** The folder a review takes its work from: it may be taken again, after a fix there. */
  readonly retake?: string;
}

/** The index's form for a new run, for a paired browser; undefined on a static report. */
export interface NewRunForm {
  readonly paired: boolean;
  /** serve can open the system's folder window: then the page's own browser isn't needed. */
  readonly choose?: boolean;
  /** The workflows a task may take: reviews aren't picked, "review what is done" is one. */
  readonly workflows: readonly { readonly name: string; readonly description: string }[];
  /** Where you work: your repos and their worktrees, offered first. */
  readonly recent: readonly string[];
  /** Where the folder browser starts. */
  readonly home: string;
}

/** The pairing box, the same on every page: the code is typed once per browser. */
export const pairingBox = (pairNote: string, placeholder: string, label: string, key = ""): string =>
  `<div class="controls" data-key="${esc(key)}"><p class="mut">${esc(pairNote)}</p>` +
  `<input id="pair-code" autocomplete="off" placeholder="${esc(placeholder)}">` +
  `<button data-action="pair">${esc(label)}</button><div class="msg"></div></div>`;

