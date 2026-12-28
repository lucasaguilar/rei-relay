// The one script a served page runs (the CSP allows no other): it follows the run, and wires the
// buttons. Each button is a POST with a JSON body, which a form on another site can't send.

export const PAGE_JS = `(() => {
  const me = document.currentScript, version = me.dataset.version, src = me.dataset.src;
  const typing = () => document.activeElement && document.activeElement.tagName === "INPUT";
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

  document.addEventListener("click", async (e) => {
    const button = e.target.closest("button[data-action]");
    if (!button) return;
    const box = button.closest(".controls"), key = box.dataset.key, msg = box.querySelector(".msg");
    const path = "/run/" + encodeURIComponent(key);
    let result;
    if (button.dataset.action === "pair") {
      result = await post("/pair", { code: box.querySelector("#pair-code").value });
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
