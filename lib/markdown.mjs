// A small markdown renderer for relay's reports: headings, paragraphs, lists, tables, code,
// quotes, bold, italics and links. No dependency, on purpose: the report must open anywhere.
//
// Safe by construction: every line is HTML-escaped BEFORE any markdown is applied, so nothing a
// run contains can become a tag. Links are made only for http(s) URLs; a javascript: or file:
// target stays as text.

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function inline(escaped) {
  // Code spans first, parked as placeholders so ** or _ inside them stay literal.
  const codes = [];
  let s = escaped.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,:;!?]|$)/g, "$1<em>$2</em>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
}

/** One line of markdown (code, bold, italics, links) as HTML, escaped first like everything else. */
export const inlineMarkdown = (s) => inline(esc(s));

const cells = (line) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(esc(c.trim())));

// <shift> demotes headings, so a document's "# Title" sits below the report's own headings.
export function renderMarkdown(text, shift = 2) {
  const lines = String(text).replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let para = [];
  const flush = () => {
    if (para.length) out.push(`<p>${para.map((l) => inline(esc(l))).join("<br>")}</p>`);
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const fence = line.match(/^\s*(```|~~~)/);
    if (fence) {
      flush();
      const body = [];
      while (++i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i]);
      out.push(`<pre><code>${esc(body.join("\n"))}</code></pre>`);
      continue;
    }

    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      flush();
      const level = Math.min(6, h[1].length + shift);
      out.push(`<h${level}>${inline(esc(h[2]))}</h${level}>`);
      continue;
    }

    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? "") && (lines[i + 1] ?? "").includes("-")) {
      flush();
      const head = cells(line);
      i++;
      const rows = [];
      while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1])) rows.push(cells(lines[++i]));
      out.push(`<table><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr>` +
        rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("") + `</table>`);
      continue;
    }

    const li = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (li) {
      flush();
      const ordered = /\d/.test(li[2]);
      const items = [];
      let j = i;
      for (; j < lines.length; j++) {
        const m = lines[j].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (m) items.push(m[3]);
        else if (/^\s{2,}\S/.test(lines[j]) && items.length) items[items.length - 1] += " " + lines[j].trim();
        else break;
      }
      i = j - 1;
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag}>${items.map((it) => {
        const box = it.match(/^\[([ xX])\]\s+(.*)$/);
        return box ? `<li class="task">${box[1].trim() ? "☑" : "☐"} ${inline(esc(box[2]))}</li>` : `<li>${inline(esc(it))}</li>`;
      }).join("")}</${tag}>`);
      continue;
    }

    const q = line.match(/^>\s?(.*)$/);
    if (q) { flush(); out.push(`<blockquote>${inline(esc(q[1]))}</blockquote>`); continue; }

    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flush(); out.push("<hr>"); continue; }

    if (!line.trim()) { flush(); continue; }
    para.push(line);
  }
  flush();
  return out.join("\n");
}

// A diff, line by line, with added and removed lines tinted.
export function renderDiff(text) {
  return `<pre class="diff">${String(text).split("\n").map((l) => {
    const cls = l.startsWith("+++") || l.startsWith("---") ? "dh" : l.startsWith("+") ? "da" : l.startsWith("-") ? "dd" : l.startsWith("@@") ? "dh" : "";
    return cls ? `<span class="${cls}">${esc(l)}</span>` : esc(l);
  }).join("\n")}</pre>`;
}
