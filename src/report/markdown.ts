// A small markdown renderer for the report: headings, paragraphs, lists, tables, code, quotes,
// bold, italics and links. No dependency, on purpose: the report must open anywhere.
//
// Safe by construction: every line is HTML-escaped BEFORE any markdown is applied, so nothing a
// run contains can become a tag. Links are made only for http(s) URLs; a javascript: or file:
// target stays as text.

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s: unknown): string => String(s).replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);

function inline(escaped: string): string {
  // Code spans first, parked as placeholders so ** or _ inside them stay literal.
  const codes: string[] = [];
  let s = escaped.replace(/`([^`]+)`/g, (_, c: string) => `\u0000${codes.push(c) - 1}\u0000`);
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>');
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,:;!?]|$)/g, "$1<em>$2</em>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => `<code>${codes[Number(i)] ?? ""}</code>`);
}

/** One line of markdown (code, bold, italics, links) as HTML, escaped first like everything else. */
export const inlineMarkdown = (s: string): string => inline(esc(s));

const cells = (line: string): string[] =>
  line.trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(esc(c.trim())));

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

/** <shift> demotes headings, so a document's "# Title" sits below the report's own headings. */
export function renderMarkdown(text: string, shift = 2): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push(`<p>${para.map((l) => inline(esc(l))).join("<br>")}</p>`);
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    const next = lines[i + 1] ?? "";

    const fence = /^\s*(```|~~~)/.exec(line);
    if (fence) {
      flush();
      const body: string[] = [];
      while (++i < lines.length && !(lines[i] as string).trim().startsWith(fence[1] as string)) body.push(lines[i] as string);
      out.push(`<pre><code>${esc(body.join("\n"))}</code></pre>`);
      continue;
    }

    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      const level = Math.min(6, (h[1] as string).length + shift);
      out.push(`<h${level}>${inline(esc(h[2]))}</h${level}>`);
      continue;
    }

    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?[\s:|-]+\|?\s*$/.test(next) && next.includes("-")) {
      flush();
      const head = cells(line);
      i++;
      const rows: string[][] = [];
      while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1] as string)) rows.push(cells(lines[++i] as string));
      out.push(
        `<table><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr>` +
          rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("") + `</table>`,
      );
      continue;
    }

    const li = LIST_ITEM.exec(line);
    if (li) {
      flush();
      const ordered = /\d/.test(li[2] as string);
      const items: string[] = [];
      let j = i;
      for (; j < lines.length; j++) {
        const l = lines[j] as string;
        const m = LIST_ITEM.exec(l);
        if (m) items.push(m[3] as string);
        else if (/^\s{2,}\S/.test(l) && items.length) items[items.length - 1] += ` ${l.trim()}`;
        else break;
      }
      i = j - 1;
      const tag = ordered ? "ol" : "ul";
      const rendered = items.map((it) => {
        const box = /^\[([ xX])\]\s+(.*)$/.exec(it);
        return box
          ? `<li class="task">${(box[1] as string).trim() ? "☑" : "☐"} ${inline(esc(box[2]))}</li>`
          : `<li>${inline(esc(it))}</li>`;
      });
      out.push(`<${tag}>${rendered.join("")}</${tag}>`);
      continue;
    }

    const q = /^>\s?(.*)$/.exec(line);
    if (q) {
      flush();
      out.push(`<blockquote>${inline(esc(q[1]))}</blockquote>`);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      flush();
      out.push("<hr>");
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    para.push(line);
  }
  flush();
  return out.join("\n");
}

/** A diff, line by line, with added and removed lines tinted. */
export function renderDiff(text: string): string {
  const line = (l: string): string => {
    const cls = l.startsWith("+++") || l.startsWith("---") || l.startsWith("@@")
      ? "dh" : l.startsWith("+") ? "da" : l.startsWith("-") ? "dd" : "";
    return cls ? `<span class="${cls}">${esc(l)}</span>` : esc(l);
  };
  return `<pre class="diff">${text.split("\n").map(line).join("\n")}</pre>`;
}
