// The one script a served page runs (the CSP allows no other): it follows the run, and wires the
// buttons. Each button is a POST with a JSON body, which a form on another site can't send.

export const PAGE_JS = `(() => {
  const me = document.currentScript, version = me.dataset.version, src = me.dataset.src;
  // A log's page opens at its end, where the step is writing; reloaded, it goes there again.
  if (document.querySelector("pre.log")) addEventListener("load", () => scrollTo(0, document.body.scrollHeight));
  // Never reload over what the person is writing: a pasted ticket would be lost.
  // Only what is on screen: an editor's hidden box holds the document, not something being typed.
  const typing = () => [...document.querySelectorAll("input, textarea")]
    .some((e) => e.offsetParent !== null && (e.value || e === document.activeElement));
  // Ask for the page's version every two seconds and reload when the run changed. Polling, not a
  // socket: it survives serve restarting, and a run's files change a few times a minute.
  setInterval(async () => {
    if (typing()) return;
    try {
      const r = await fetch(src, { cache: "no-store" });
      if (r.ok && (await r.text()) !== version) location.reload();
    } catch { /* serve is restarting: ask again next time */ }
  }, 2000);

  // A stage's panel opens in place: an anchor would scroll the bar off the screen, and the bar is
  // what the person is looking at. Kept across the reloads that follow the run, per page.
  document.body.classList.add("js");
  const stageKey = "rei-relay-stage:" + location.pathname;
  let openStage = "";
  // It slides in under the stage clicked, with a caret pointing at it, so the person sees which
  // click opened it. Not when the page reloads by itself: the panel would jump at every change.
  const caret = () => {
    const panel = document.querySelector(".stage-panel.open"), card = document.querySelector(".stage.sel");
    if (!panel || !card) return;
    const c = card.getBoundingClientRect(), p = panel.getBoundingClientRect();
    panel.style.setProperty("--caret", Math.max(12, c.left + c.width / 2 - p.left - 6) + "px");
  };
  addEventListener("resize", caret);
  const showStage = (name, animate = true) => {
    openStage = name;
    for (const p of document.querySelectorAll(".stage-panel")) {
      const on = p.id === "stage-" + name;
      p.classList.toggle("still", !animate);
      if (on) { p.classList.remove("closing"); p.classList.add("open"); continue; }
      if (!p.classList.contains("open")) continue;
      // Closing slides out, unless another panel takes its place: then it just goes.
      if (!animate || name) { p.classList.remove("open", "closing"); continue; }
      p.classList.add("closing");
      const done = () => { if (p.classList.contains("closing")) p.classList.remove("open", "closing"); };
      p.addEventListener("animationend", done, { once: true });
      setTimeout(done, 250); // no animation runs with reduced motion: no animationend either
    }
    for (const a of document.querySelectorAll(".stage a")) a.parentElement.classList.toggle("sel", a.getAttribute("href") === "#stage-" + name);
    caret();
    if (name) sessionStorage.setItem(stageKey, name); else sessionStorage.removeItem(stageKey);
  };
  if (location.hash.startsWith("#stage-")) {
    showStage(location.hash.slice(7));
    history.replaceState(null, "", location.pathname + location.search);
  } else showStage(sessionStorage.getItem(stageKey) || "", false);
  document.addEventListener("click", (e) => {
    const link = e.target.closest('.stage a[href^="#stage-"], .stage-panel a.close');
    if (!link) return;
    e.preventDefault();
    const name = link.classList.contains("close") ? "" : link.getAttribute("href").slice(7);
    showStage(name === openStage ? "" : name);
  });

  // The tabs under the state. The one picked stays across the reloads that follow the run, until
  // the run moves to where the page would open on another (a plan to approve, a run done).
  const tabKey = "rei-relay-tab:" + location.pathname;
  const panels = [...document.querySelectorAll(".tab-panel")];
  const first = panels[0] ? panels[0].dataset.first : "";
  const showTab = (id) => {
    for (const p of panels) p.classList.toggle("on", p.dataset.tab === id);
    for (const a of document.querySelectorAll(".tabs a")) a.classList.toggle("sel", a.dataset.tab === id);
    sessionStorage.setItem(tabKey, JSON.stringify({ tab: id, first }));
  };
  try {
    const kept = JSON.parse(sessionStorage.getItem(tabKey) || "null");
    if (kept && kept.first === first && panels.some((p) => p.dataset.tab === kept.tab)) showTab(kept.tab);
  } catch { /* nothing kept */ }

  // What you unfold or fold stays so: the page reloads every time the run changes. Both ways, as
  // the help comes open and your agent's box folded.
  const foldKey = "rei-relay-fold:" + location.pathname;
  let folds = {};
  try { folds = JSON.parse(sessionStorage.getItem(foldKey) || "{}"); } catch { /* nothing kept */ }
  for (const [id, open] of Object.entries(folds)) { const d = document.getElementById(id); if (d && d.tagName === "DETAILS") d.open = open; }
  document.addEventListener("toggle", (e) => {
    const d = e.target;
    if (!d.id || d.tagName !== "DETAILS") return;
    folds[d.id] = d.open;
    sessionStorage.setItem(foldKey, JSON.stringify(folds));
  }, true);

  // A link to a piece of evidence opens its tab and unfolds it: a closed <details> as a target
  // shows only its title, and one in a hidden tab shows nothing at all.
  const reveal = (id) => {
    const el = id && document.getElementById(id);
    if (!el) return false;
    const panel = el.closest(".tab-panel");
    if (panel) showTab(panel.dataset.tab);
    if (el.tagName === "DETAILS") el.open = true;
    el.scrollIntoView({ block: "start" });
    return true;
  };
  const openTarget = () => { if (location.hash.length > 1) reveal(decodeURIComponent(location.hash.slice(1))); };
  addEventListener("hashchange", openTarget);
  openTarget();
  document.addEventListener("click", (e) => {
    const tab = e.target.closest(".tabs a");
    if (tab) { e.preventDefault(); showTab(tab.dataset.tab); return; }
    const link = e.target.closest('.stage-panel a[href^="#"]:not(.close)');
    if (link && reveal(decodeURIComponent(link.getAttribute("href").slice(1)))) e.preventDefault();
  });

  async function post(url, body) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const answer = await r.json().catch(() => ({ message: r.statusText }));
    return [r.ok, answer.message];
  }

  // The new-run form: the request, then the folder (serve says what it holds), then what to do.
  // Only what applies to the folder picked can be pressed, and each action says what it will do.
  const form = document.querySelector(".new-run[data-text]");
  // Declared out here: the click handler, outside the form's block, uses them.
  let openFolder = async () => {}, chosen, typedBase = () => "";
  if (form) {
    const T = JSON.parse(form.dataset.text), $ = (id) => form.querySelector("#" + id);
    // Backslashes doubled: this script is a template literal, which would eat single ones.
    const fill = (s, v) => s.replace(/\\{(\\w+)\\}/g, (_, k) => String(v[k] ?? ""));
    const key = $("nr-key"), text = $("nr-text"), folderIn = $("nr-folder"), browser = $("nr-browser"), found = $("nr-found");
    const review = form.querySelector("[data-do=review]"), doIt = form.querySelector("[data-do=do]"), baseIn = $("nr-base");
    // The base is serve's (the folder's main branch) until the person types another one.
    typedBase = () => (baseIn.dataset.typed ? baseIn.value.trim() : "");
    // The run's name comes from the request's key (PROJ-123) until the person types one.
    key.addEventListener("input", () => { key.dataset.typed = key.value ? "1" : ""; });
    text.addEventListener("input", () => {
      if (key.dataset.typed) return;
      const m = /\\b[A-Z][A-Z0-9]+-\\d+\\b/.exec(text.value);
      key.value = m ? m[0] : "";
    });
    const folderButton = (label, path, git) => {
      const b = document.createElement("button");
      b.dataset.action = "open"; b.dataset.path = path; b.textContent = label;
      if (git) b.className = "git";
      return b;
    };
    const show = (view, browse) => {
      chosen = view;
      folderIn.value = view.path;
      if (browse) {
        browser.replaceChildren(...(view.up ? [folderButton("↑ " + T.up, view.up)] : []),
          ...view.folders.map((f) => folderButton(f.name + "/", f.path, f.git)));
        browser.hidden = false;
      }
      const w = view.work;
      if (!w) {
        found.textContent = T.notGit;
        review.disabled = doIt.disabled = true;
        $("nr-review-note").textContent = $("nr-do-note").textContent = "";
        return;
      }
      baseIn.value = w.base;
      const v = { ...w, branch: w.branch || T.noBranch, where: fill(w.isWorktree ? T.worktreeOf : T.repoNamed, { repo: w.repoName }) };
      found.textContent = fill(T.found, v);
      const anything = w.commits + w.uncommitted > 0;
      review.disabled = !anything;
      $("nr-review-note").textContent = fill(anything ? T.reviewNote : T.nothingNew, v);
      doIt.disabled = false;
      $("nr-do-note").textContent = fill(T.doItNote, v) + (w.uncommitted ? " " + T.doItUncommitted : "");
    };
    openFolder = async (path, browse, keepBase) => {
      if (!keepBase) baseIn.dataset.typed = "";
      const r = await post("/folder", { path, base: typedBase() });
      const msg = form.querySelector(".msg");
      if (!r[0]) { msg.textContent = r[1]; return; }
      msg.textContent = "";
      show(r[1], browse);
    };
    folderIn.addEventListener("change", () => openFolder(folderIn.value, !browser.hidden));
    baseIn.addEventListener("input", () => { baseIn.dataset.typed = baseIn.value.trim() ? "1" : ""; });
    baseIn.addEventListener("change", () => { if (chosen) openFolder(chosen.path, false, true); });
  }

  document.addEventListener("click", async (e) => {
    const button = e.target.closest("button[data-action]");
    if (!button) return;
    const box = button.closest(".controls"), key = box.dataset.key, msg = box.querySelector(".msg");
    const path = "/run/" + encodeURIComponent(key);
    let result;
    const val = (id) => box.querySelector("#" + id).value;
    // While serve answers, the button says so: disabled, with a spinner, the last message gone.
    const send = async (url, body) => {
      button.disabled = true; button.classList.add("busy"); if (msg) msg.textContent = "";
      try { return await post(url, body); } finally { button.classList.remove("busy"); button.disabled = false; }
    };
    if (["edit", "cancel", "save"].includes(button.dataset.action)) {
      const raw = box.querySelector(".raw"), show = (name, on) => { box.querySelector("[data-action=" + name + "]").hidden = !on; };
      if (button.dataset.action !== "save") {
        const editing = button.dataset.action === "edit";
        if (!editing) raw.value = raw.defaultValue;
        raw.hidden = !editing; show("edit", !editing); show("save", editing); show("cancel", editing);
        if (editing) raw.focus();
        return;
      }
      result = await send(path + "/save", { file: box.dataset.file, hash: box.dataset.hash, text: raw.value });
      if (result[0]) { raw.hidden = true; location.reload(); return; }
    } else if (button.dataset.action === "choose") {
      // The window opens at serve, on this screen; the answer comes when the person has picked.
      button.disabled = true;
      result = await send("/choose", {});
      button.disabled = false;
      if (result[0] && result[1]) await openFolder(result[1], false);
      if (result[0]) return;
    } else if (["browse", "open", "pick"].includes(button.dataset.action)) {
      const home = form.dataset.home, typed = box.querySelector("#nr-folder").value;
      const where = button.dataset.path || (button.dataset.action === "browse" ? typed || home : home);
      await openFolder(where, button.dataset.action !== "pick");
      return;
    } else if (button.dataset.action === "new") {
      button.disabled = true;
      const fields = { text: val("nr-text"), key: val("nr-key"), folder: chosen ? chosen.path : val("nr-folder"),
        action: button.dataset.do, workflow: val("nr-workflow"), base: typedBase() };
      result = await send("/new", fields);
      if (result[0]) { for (const e of box.querySelectorAll("input, textarea")) e.value = ""; location.href = "/run/" + encodeURIComponent(result[1]); return; }
    } else if (button.dataset.action === "pair") {
      result = await send("/pair", { code: val("pair-code") });
    } else if (button.dataset.action === "approve") {
      const gate = button.dataset.gate;
      // Typed in the page: a browser inside another app may never show its own dialogs.
      result = await send(path + "/approve", { gate, key: val("approve-key").trim(), hash: button.dataset.hash });
    } else if (button.dataset.action === "accept-scope") {
      result = await send(path + "/accept-scope", { file: box.dataset.file, reason: box.querySelector("input.why").value });
      if (result[0]) { box.querySelector("input.why").value = ""; location.reload(); return; }
    } else if (button.dataset.action === "revert") {
      result = await send(path + "/revert", { file: box.dataset.file });
      if (result[0]) { location.reload(); return; }
    } else if (button.dataset.action === "retake") {
      button.disabled = true;
      result = await send(path + "/retake", {});
    } else if (button.dataset.action === "redo") {
      result = await send(path + "/run", { from: button.dataset.step });
    } else {
      button.disabled = true;
      result = await send(path + "/run", {});
    }
    if (result[0]) location.reload();
    else { button.disabled = false; msg.textContent = result[1]; }
  });
})();
`;
