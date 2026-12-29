// The one script a served page runs (the CSP allows no other): it follows the run, and wires the
// buttons. Each button is a POST with a JSON body, which a form on another site can't send.

export const PAGE_JS = `(() => {
  const me = document.currentScript, version = me.dataset.version, src = me.dataset.src;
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

  async function post(url, body) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const answer = await r.json().catch(() => ({ message: r.statusText }));
    return [r.ok, answer.message];
  }

  // The new-run form shows the fields of what is picked, and only the folders of the repo picked.
  // Folders are rebuilt, not hidden: Safari shows a hidden option of a select anyway.
  const form = document.querySelector(".new-run"), kind = form && form.querySelector("#nr-kind");
  const folders = [];
  let shape = () => {};
  if (kind) {
    const folder = form.querySelector("#nr-folder"), base = form.querySelector("#nr-base"), text = form.querySelector("#nr-text");
    folders.push(...[...folder.options].map((o) => [o.dataset.repo, o.value]));
    let shownFor;
    shape = () => {
      const k = kind.value, repo = form.querySelector("#nr-repo").value;
      for (const g of form.querySelectorAll(".nr-group")) g.hidden = !g.dataset.for.split(" ").includes(k);
      if (repo !== shownFor) {
        folder.replaceChildren(...folders.filter(([r]) => r === repo).map(([r, f]) => { const o = new Option(f, f); o.dataset.repo = r; return o; }));
        shownFor = repo;
      }
      base.placeholder = base.dataset[k] || "";
      text.placeholder = k === "task" ? text.dataset.task : text.dataset.review;
    };
    form.addEventListener("change", shape);
    shape();
  }

  document.addEventListener("click", async (e) => {
    const button = e.target.closest("button[data-action]");
    if (!button) return;
    const box = button.closest(".controls"), key = box.dataset.key, msg = box.querySelector(".msg");
    const path = "/run/" + encodeURIComponent(key);
    let result;
    const val = (id) => box.querySelector("#" + id).value;
    if (["edit", "cancel", "save"].includes(button.dataset.action)) {
      const raw = box.querySelector(".raw"), show = (name, on) => { box.querySelector("[data-action=" + name + "]").hidden = !on; };
      if (button.dataset.action !== "save") {
        const editing = button.dataset.action === "edit";
        if (!editing) raw.value = raw.defaultValue;
        raw.hidden = !editing; show("edit", !editing); show("save", editing); show("cancel", editing);
        if (editing) raw.focus();
        return;
      }
      result = await post(path + "/save", { file: box.dataset.file, hash: box.dataset.hash, text: raw.value });
      if (result[0]) { raw.hidden = true; location.reload(); return; }
    } else if (button.dataset.action === "add-repo") {
      result = await post("/repos", { path: val("nr-add") });
      const select = box.querySelector("#nr-repo");
      if (result[0] && !select) { box.querySelector("#nr-add").value = ""; location.reload(); return; }
      if (result[0]) {
        // Picked at once, without a reload: what you already pasted stays where it is.
        if (![...select.options].some((o) => o.value === result[1])) select.add(new Option(result[1], result[1]));
        select.value = result[1];
        // A repo added here is a folder its work can be reviewed in, before any reload lists more.
        if (!folders.some(([r]) => r === result[1])) folders.push([result[1], result[1]]);
        shape();
        box.querySelector("#nr-add").value = "";
        msg.textContent = "";
        return;
      }
    } else if (button.dataset.action === "new") {
      button.disabled = true;
      const fields = { key: val("nr-key"), repo: val("nr-repo"), workflow: val("nr-workflow"), branch: val("nr-branch"), text: val("nr-text"),
        kind: val("nr-kind"), folder: val("nr-folder"), base: val("nr-base") };
      result = await post("/new", fields);
      if (result[0]) { for (const e of box.querySelectorAll("input, textarea")) e.value = ""; location.href = "/run/" + encodeURIComponent(result[1]); return; }
    } else if (button.dataset.action === "pair") {
      result = await post("/pair", { code: val("pair-code") });
    } else if (button.dataset.action === "approve") {
      const gate = button.dataset.gate;
      const typed = prompt("Type the run key (" + key + ") to approve the " + gate + ":");
      if (typed === null) return;
      result = await post(path + "/approve", { gate, key: typed, hash: button.dataset.hash });
    } else {
      button.disabled = true;
      result = await post(path + "/run", {});
    }
    if (result[0]) location.reload();
    else { button.disabled = false; msg.textContent = result[1]; }
  });
})();
`;
