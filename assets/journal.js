/**
 * THEE Journal v2 — shared reader code (used by index.html and admin.html)
 * Plain JavaScript, no build step.
 */
(function () {
  "use strict";

  // ---------- small utilities ----------
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));

  function esc(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
  }

  function num(v) {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[\s,]/g, ""));
    return isFinite(n) ? n : null;
  }

  function slugify(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80);
  }

  function fmtNumber(n, digits) {
    if (n === null) return "—";
    return n.toLocaleString(undefined, { minimumFractionDigits: digits || 0, maximumFractionDigits: digits === undefined ? 2 : digits });
  }

  // "$1,234" / "-$1,234" / "1,234 THB"
  function fmtMoney(v, currency) {
    const n = num(v);
    if (n === null) return "—";
    const cur = (currency || "$").trim();
    const abs = Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 });
    const sign = n < 0 ? "-" : n > 0 ? "+" : "";
    if (cur.length <= 1) return `${sign}${cur}${abs}`;
    return `${sign}${abs} ${cur}`;
  }
  function fmtPlain(v, currency) {
    const n = num(v);
    if (n === null) return "—";
    const cur = (currency || "$").trim();
    const abs = Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 });
    const s = n < 0 ? "-" : "";
    return cur.length <= 1 ? `${s}${cur}${abs}` : `${s}${abs} ${cur}`;
  }

  function wordCount(s) { return (s || "").trim().split(/\s+/).filter(Boolean).length; }
  function readMinutes(s) { return Math.max(1, Math.round(wordCount(s) / 220)); }

  function fmtDate(d) {
    if (!d) return "";
    const t = new Date(d + (String(d).length === 10 ? "T00:00:00" : ""));
    if (isNaN(t)) return String(d);
    return t.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }

  // ---------- post model (keeps the old field names, so old posts still work) ----------
  const TYPES = { backtest: "Backtest Report", optimization: "Optimization Study", article: "Strategy Guide" };
  const VERDICTS = { promising: "Promising", meh: "Mixed", failed: "Failed" };

  function normalizePost(p) {
    p = Object.assign({}, p || {});
    p.type = TYPES[p.type] ? p.type : "article";
    p.id = String(p.id || slugify(p.title) || "post-" + Date.now());
    p.title = p.title || "Untitled Article";
    p.date = p.date || new Date().toISOString().slice(0, 10);
    p.tags = Array.isArray(p.tags) ? p.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean) : [];
    p.attachments = Array.isArray(p.attachments) ? p.attachments : [];
    p.content = p.content || "";
    p.summary = p.summary || "";
    // Old posts have no currency: Thai futures (TFEX / SET50) and posts written in THB are in baht
    if (!p.currency) p.currency = /\bTHB\b|บาท/.test(p.content + " " + p.summary) || /TFEX|S50|SET50/i.test(p.symbol || "") ? "THB" : "$";
    if (p.equity_curve && !Array.isArray(p.equity_curve)) p.equity_curve = null;
    if (Array.isArray(p.equity_curve)) p.equity_curve = p.equity_curve.map(Number).filter((n) => isFinite(n));
    if (isMadeUpCurve(p)) p.equity_curve = null;
    if (Array.isArray(p.trades_pnl)) p.trades_pnl = p.trades_pnl.map(Number).filter((n) => isFinite(n));
    // The old studio also invented Sharpe as profit factor × 0.95 (stored as text like "0.36")
    if (typeof p.sharpe_ratio === "string" && num(p.profit_factor) !== null && p.sharpe_ratio === (num(p.profit_factor) * 0.95).toFixed(2)) p.sharpe_ratio = null;
    return p;
  }

  // The old Antigravity studio invented an 11-point curve from the net profit
  // (start + profit spread over 10 steps + a sine wobble). Those aren't real results, so hide them.
  function isMadeUpCurve(p) {
    const c = p.equity_curve, dep = num(p.initial_deposit), np = num(p.net_profit);
    if (!Array.isArray(c) || c.length !== 11 || dep === null || np === null || c[0] !== dep) return false;
    for (let i = 1; i <= 10; i++) {
      const fake = Math.round(dep + np * (i / 10) + Math.sin(i * 1.5) * (np * 0.08));
      if (Math.abs(c[i] - fake) > 1) return false;
    }
    return true;
  }

  function hasStats(p) {
    return [p.profit_factor, p.win_rate, p.net_profit, p.max_drawdown_percent, p.total_trades].some((v) => num(v) !== null);
  }

  // Where an attachment lives: a repo path (uploads/...) or an embedded data: URL
  function attachmentHref(att) {
    const u = att.path || att.data || "";
    return safeUrl(u, true);
  }

  // ---------- safe markdown (headings, lists, tables, code, quotes, links, images) ----------
  function safeUrl(u, allowData) {
    u = String(u || "").trim();
    if (allowData && /^data:(image\/(png|jpe?g|gif|webp)|text\/(html|xml|csv|plain)|application\/[\w.+-]+)[;,]/i.test(u)) return u;
    if (/^(https?:|mailto:|#|\/|\.\/|uploads\/|data\/)/i.test(u)) return u;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) return u; // relative path
    return "#";
  }

  // "att:file.png" in markdown points at one of the post's attachments
  let resolveAtt = null;
  function resolveLink(u) {
    u = u.replace(/&amp;/g, "&");
    if (/^att:/i.test(u) && resolveAtt) return resolveAtt(decodeURIComponent(u.slice(4))) || "#";
    return safeUrl(u, true);
  }

  function inline(text) {
    const codes = [];
    let t = String(text).replace(/`([^`]+)`/g, (_, c) => "\u0000" + (codes.push(c) - 1) + "\u0000");
    t = esc(t)
      .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, u) => `<img alt="${alt}" src="${esc(resolveLink(u))}" loading="lazy">`)
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, u) => `<a href="${esc(resolveLink(u))}" target="_blank" rel="noopener">${label}</a>`)
      .replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>")
      .replace(/__([^_]+?)__/g, "<strong>$1</strong>")
      .replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, "$1<em>$2</em>")
      .replace(/~~([^~]+)~~/g, "<del>$1</del>")
      .replace(/(^|[\s(])(https?:\/\/[^\s<]+)/g, (_, pre, u) => `${pre}<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
    return t.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[i])}</code>`);
  }

  function renderMarkdown(src, attachments) {
    if (attachments !== undefined) {
      const prev = resolveAtt;
      resolveAtt = (name) => { const a = (attachments || []).find((x) => x.name === name); return a ? attachmentHref(a) : null; };
      try { return renderMarkdown(src); } finally { resolveAtt = prev; }
    }
    const L = String(src || "").replace(/\r/g, "").split("\n");
    const out = [];
    let i = 0;
    const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l || "");
    const isBlock = (l) => /^(```|#{1,6}\s|>\s?|\s*[-*+]\s+|\s*\d+[.)]\s+|(-{3,}|\*{3,}|_{3,})\s*$)/.test(l);
    const cells = (r) => r.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

    while (i < L.length) {
      const l = L[i];
      if (!l.trim()) { i++; continue; }

      if (/^```/.test(l)) {
        const buf = []; i++;
        while (i < L.length && !/^```/.test(L[i])) buf.push(L[i++]);
        i++;
        out.push(`<pre><code>${esc(buf.join("\n"))}</code></pre>`);
        continue;
      }
      let m;
      if ((m = l.match(/^(#{1,6})\s+(.*)$/))) {
        const lv = Math.min(m[1].length, 4);
        out.push(`<h${lv}>${inline(m[2])}</h${lv}>`); i++; continue;
      }
      if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { out.push("<hr>"); i++; continue; }
      if (/^>\s?/.test(l)) {
        const buf = [];
        while (i < L.length && /^>\s?/.test(L[i])) buf.push(L[i++].replace(/^>\s?/, ""));
        out.push(`<blockquote>${renderMarkdown(buf.join("\n"))}</blockquote>`);
        continue;
      }
      if (l.includes("|") && isTableSep(L[i + 1])) {
        const head = cells(l);
        const align = cells(L[i + 1]).map((c) => (/^:-+:$/.test(c) ? "center" : /-+:$/.test(c) ? "right" : ""));
        i += 2;
        const rows = [];
        while (i < L.length && L[i].includes("|") && L[i].trim()) rows.push(cells(L[i++]));
        const st = (k) => (align[k] ? ` style="text-align:${align[k]}"` : "");
        out.push(`<div class="table-wrap"><table><thead><tr>${head.map((h, k) => `<th${st(k)}>${inline(h)}</th>`).join("")}</tr></thead><tbody>${rows
          .map((r) => `<tr>${head.map((_, k) => `<td${st(k)}>${inline(r[k] || "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
        continue;
      }
      if (/^\s*[-*+]\s+/.test(l) || /^\s*\d+[.)]\s+/.test(l)) {
        const ordered = /^\s*\d+[.)]\s+/.test(l);
        const re = ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*+]\s+/;
        const items = [];
        while (i < L.length && (re.test(L[i]) || (/^\s{2,}\S/.test(L[i]) && items.length))) {
          if (re.test(L[i])) items.push(L[i].replace(re, ""));
          else items[items.length - 1] += " " + L[i].trim();
          i++;
        }
        const tag = ordered ? "ol" : "ul";
        out.push(`<${tag}>${items.map((it) => `<li>${inline(it)}</li>`).join("")}</${tag}>`);
        continue;
      }
      const buf = [];
      while (i < L.length && L[i].trim() && !isBlock(L[i]) && !(L[i].includes("|") && isTableSep(L[i + 1]))) buf.push(L[i++]);
      if (!buf.length) { buf.push(L[i++]); }
      out.push(`<p>${buf.map(inline).join("<br>")}</p>`);
    }
    return out.join("\n");
  }

  // ---------- cards ----------
  function typeBadges(post) {
    const verdict = post.verdict && VERDICTS[post.verdict]
      ? `<span class="badge badge-verdict-${post.verdict}">${VERDICTS[post.verdict]}</span>` : "";
    const draft = post.draft ? `<span class="badge badge-draft">Draft</span>` : "";
    if (post.type === "article") {
      return `<span class="badge badge-type-article">${esc(post.category || "Strategy Guide")}</span>
        ${post.symbol ? `<span class="badge badge-symbol">${esc(post.symbol)}</span>` : ""}${verdict}${draft}`;
    }
    return `${post.symbol ? `<span class="badge badge-symbol">${esc(post.symbol)}</span>` : ""}
      ${post.timeframe ? `<span class="badge badge-timeframe">${esc(post.timeframe)}</span>` : ""}
      <span class="badge badge-type-${post.type}">${TYPES[post.type]}</span>${verdict}${draft}`;
  }

  function statCell(label, value, cls) {
    return `<div class="stat-cell"><span class="stat-cell-label">${label}</span><span class="stat-cell-value ${cls || ""}">${value}</span></div>`;
  }

  // Net profit as % of return on a realistic account (chart_capital), shown with that starting balance.
  function returnPct(p) {
    const np = num(p.net_profit), cap = num(p.chart_capital);
    if (np === null || !cap) return null;
    return (np / cap) * 100;
  }
  function fmtPct(v) {
    const d = Math.abs(v) < 1 ? 2 : 1;
    return (v > 0 ? "+" : v < 0 ? "-" : "") + Math.abs(v).toFixed(d) + "%";
  }

  // Trade size: lots for CFDs, contracts per trade for futures.
  function sizeLabel(p) { return p.position_unit === "contract" ? "Contracts / Trade" : "Lot Size"; }
  function sizeValue(p) {
    const n = num(p.position_size);
    if (n === null) return null;
    return p.position_unit === "contract" ? `${n} contract${n === 1 ? "" : "s"}` : `${n.toFixed(n % 1 ? 2 : 1)} lot${n === 1 ? "" : "s"}`;
  }

  function cardStats(p) {
    if (!hasStats(p)) return "";
    const np = num(p.net_profit), pf = num(p.profit_factor), wr = num(p.win_rate), dd = num(p.max_drawdown_percent), tr = num(p.total_trades);
    const rp = returnPct(p), opt = p.type === "optimization";
    const profitCells = rp !== null
      ? statCell(opt ? "Best Pass Return" : "Net Return", fmtPct(rp), rp >= 0 ? "val-green" : "val-red") + statCell("Initial Balance", fmtPlain(num(p.chart_capital), p.currency))
      : np !== null ? statCell(opt ? "Best Pass Profit" : "Net Profit", fmtMoney(np, p.currency), np >= 0 ? "val-green" : "val-red") : "";
    const sizeCell = sizeValue(p) ? statCell(sizeLabel(p), sizeValue(p)) : "";
    return `<div class="card-stats-grid">
      ${profitCells}${sizeCell}
      ${pf !== null ? statCell(p.type === "optimization" ? "Best Pass PF" : "Profit Factor", pf, pf >= 1 ? "val-green" : "val-red") : ""}
      ${wr !== null ? statCell(p.type === "optimization" ? "Best Pass Win Rate" : "Win Rate", wr + "%", "val-blue") : ""}
      ${dd !== null ? statCell("Max Drawdown", Math.abs(dd) + "%", "val-amber") : ""}
      ${tr !== null ? statCell(p.type === "optimization" ? "Best Pass Trades" : "Trades", fmtNumber(tr, 0)) : ""}
    </div>`;
  }

  // Same instrument = same row: "S50!", "S50IF_CON", "S50IF_U26" all become "S50"
  function instrumentKey(p) {
    let k = String(p.symbol || "").toUpperCase().replace(/:.*$/, "").replace(/[^A-Z0-9_]/g, "");
    k = k.replace(/_(CON|[FGHJKMNQUVXZ]\d{2})$/, "").replace(/IF$/, "");
    return k;
  }

  // Backtests and optimizations of one instrument are shown together; the row sits where its first post would be
  function groupRows(list) {
    const types = new Map();
    list.forEach((p) => { const k = p.type !== "article" && instrumentKey(p); if (k) (types.get(k) || types.set(k, new Set()).get(k)).add(p.type); });
    const paired = (k) => k && types.get(k) && types.get(k).has("backtest") && types.get(k).has("optimization");
    const rows = [], byKey = new Map();
    list.forEach((p) => {
      const k = p.type !== "article" && instrumentKey(p);
      if (paired(k)) {
        if (byKey.has(k)) { byKey.get(k).push(p); return; }
        byKey.set(k, [p]); rows.push(byKey.get(k));
      } else rows.push([p]);
    });
    return rows;
  }

  function pairHtml(row, opts) {
    const left = row.filter((p) => p.type === "backtest"), right = row.filter((p) => p.type === "optimization");
    const col = (items, label) => `<div class="instrument-col"><div class="instrument-col-label">${label}</div>${items.map((p) => cardHtml(p, opts)).join("")}</div>`;
    return `<section class="instrument-row">
      <div class="instrument-row-head"><span class="badge badge-symbol">${esc(({ DD: "DAX", FDAX: "DAX", GER40: "DAX" })[instrumentKey(row[0])] || instrumentKey(row[0]))}</span><span>${row.length} studies on this instrument</span></div>
      <div class="instrument-cols">${col(left, "Backtest")}${col(right, "Optimization")}</div>
    </section>`;
  }

  function cardHtml(post, opts) {
    const att = post.attachments.length ? `<span class="badge" style="background:var(--border-color);">📎 ${post.attachments.length}</span>` : "";
    const tags = post.tags.length ? `<div class="card-meta">${post.tags.map((t) => `<span class="tag-chip" data-tag="${esc(t)}">#${esc(t)}</span>`).join("")}</div>` : "";
    return `<article class="post-card" data-id="${esc(post.id)}" tabindex="0">
      <div class="card-header-line">
        <div class="badges-group">${typeBadges(post)}${att}</div>
        <span class="card-date">${esc(fmtDate(post.date))}</span>
      </div>
      <h2 class="card-title">${esc(post.title)}</h2>
      ${post.summary ? `<p class="card-summary">${esc(post.summary)}</p>` : ""}
      ${cardStats(post)}
      ${tags}
      <div class="card-footer">
        <span>Read Full Article →</span>
        <div style="display:flex; align-items:center; gap:8px;">
          <span style="color:var(--text-subtle); font-weight:500;">${post.ea_name ? `<span class="card-system">System: ${esc(post.ea_name)} · </span>` : ""}${readMinutes(post.content)} min read</span>
          ${opts && opts.admin ? `<button type="button" class="btn btn-secondary btn-sm" data-edit="${esc(post.id)}">✏️ Edit</button>` : ""}
        </div>
      </div>
    </article>`;
  }

  // ---------- reader modal ----------
  function readerHtml(post) {
    const p = post;
    let detail = "";
    if (p.type !== "article" || hasStats(p)) {
      const np = num(p.net_profit), pf = num(p.profit_factor), wr = num(p.win_rate), dd = num(p.max_drawdown_percent),
        tr = num(p.total_trades), dep = num(p.initial_deposit), sh = num(p.sharpe_ratio), npp = num(p.net_profit_percent), runs = num(p.runs);
      const metric = (label, val, cls) => `<div class="metric-card"><span class="label">${label}</span><span class="val ${cls || ""}">${val}</span></div>`;
      const grid = [
        returnPct(p) !== null
          ? metric(p.type === "optimization" ? "Best Pass Return" : "Net Return", fmtPct(returnPct(p)), np >= 0 ? "val-green" : "val-red") + metric("Initial Balance", fmtPlain(num(p.chart_capital), p.currency))
          : np !== null ? metric("Net Profit", fmtMoney(np, p.currency) + (npp !== null ? ` (${npp > 0 ? "+" : ""}${npp}%)` : ""), np >= 0 ? "val-green" : "val-red") : "",
        sizeValue(p) ? metric(sizeLabel(p), sizeValue(p)) : "",
        pf !== null ? metric("Profit Factor", pf, pf >= 1 ? "val-green" : "val-red") : "",
        wr !== null ? metric("Win Rate", wr + "%", "val-blue") : "",
        dd !== null ? metric("Max Drawdown", Math.abs(dd) + "%", "val-amber") : "",
        tr !== null ? metric("Total Trades", fmtNumber(tr, 0)) : "",
        sh !== null ? metric("Sharpe (MT5)", sh) : "",
        runs !== null ? metric("Passes Tested", fmtNumber(runs, 0)) : "",
      ].join("");

      const params = p.parameters && typeof p.parameters === "object" && Object.keys(p.parameters).length
        ? `<h3 style="margin-top:24px; font-size:1.1rem; font-weight:700;">Strategy Parameters</h3>
           <table class="params-table"><thead><tr><th>Parameter</th><th>Value</th></tr></thead><tbody>${Object.entries(p.parameters)
             .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(String(v))}</td></tr>`).join("")}</tbody></table>` : "";

      const best = p.best_params ? `<div style="margin-top:14px; font-size:0.88rem;"><span style="font-size:0.75rem; text-transform:uppercase; color:var(--text-subtle); font-weight:600;">Best Settings</span><div style="margin-top:2px;">${esc(p.best_params)}</div></div>` : "";

      const curve = chartsHtml(p);

      detail = `<div class="report-banner">
          <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:12px;">
            <div><div style="font-size:0.75rem; text-transform:uppercase; color:var(--text-subtle); font-weight:600;">System / Model</div>
              <div style="font-size:1.05rem; font-weight:700; color:var(--accent-blue);">${esc(p.ea_name || "Discretionary / Rule-Based")}</div></div>
            <div><div style="font-size:0.75rem; text-transform:uppercase; color:var(--text-subtle); font-weight:600;">Research Period</div>
              <div style="font-size:0.92rem;">${esc(p.period || "—")}</div></div>
            <div><div style="font-size:0.75rem; text-transform:uppercase; color:var(--text-subtle); font-weight:600;">Modelling Quality</div>
              <div style="font-size:0.92rem; color:var(--accent-emerald); font-weight:600;">${esc(p.modelling_quality || "—")}</div></div>
          </div>
          ${grid ? `<div class="report-grid">${grid}</div>` : ""}
          ${best}
        </div>${curve}${params}`;
    }

    const atts = p.attachments.length
      ? `<div class="post-attachments-section"><div class="post-attachments-title">📎 Attached Files, Reports & Data (${p.attachments.length})</div>
          <div class="post-attachments-grid">${p.attachments.map((a) => {
            const icon = { image: "🖼️", excel: "📊", html: "🌐", xml: "📋" }[a.type] || "📄";
            return `<a href="${esc(attachmentHref(a))}" download="${esc(a.name)}" target="_blank" rel="noopener" class="download-pill"><span>${icon}</span><span>${esc(a.name)}</span><span style="font-size:0.75rem; color:var(--text-subtle);">(${esc(a.size || "Download")})</span></a>`;
          }).join("")}</div></div>` : "";

    const tags = p.tags.length ? `<div class="tags-bar" style="margin:0 0 18px;">${p.tags.map((t) => `<span class="tag-chip" data-tag="${esc(t)}">#${esc(t)}</span>`).join("")}</div>` : "";

    return `${tags}${detail}<div class="article-content">${renderMarkdown(p.content || p.summary || "", p.attachments)}</div>${atts}`;
  }

  // ---------- charts: per-trade equity (% of start) and Monte Carlo ----------
  // A post can carry trades_pnl (profit of every closed trade, from the MT5 report)
  // or an older equity_curve (balance points). Both become % of the starting balance.
  function equitySeries(p) {
    const dep = num(p.chart_capital) || num(p.initial_deposit);
    if (Array.isArray(p.trades_pnl) && p.trades_pnl.length && dep) {
      let cum = 0;
      const pct = [0], bal = [dep];
      p.trades_pnl.forEach((t) => { cum += Number(t) || 0; pct.push((cum / dep) * 100); bal.push(dep + cum); });
      return { pct, bal, pnl: p.trades_pnl.map(Number), perTrade: true, dep };
    }
    const c = p.equity_curve;
    if (Array.isArray(c) && c.length > 1 && c[0]) {
      return { pct: c.map((v) => (v / c[0] - 1) * 100), bal: c.slice(), pnl: null, perTrade: false, dep: c[0] };
    }
    return null;
  }

  function maxDrawdownPct(bal) {
    let peak = bal[0], dd = 0;
    for (const b of bal) { if (b > peak) peak = b; if (peak > 0) dd = Math.max(dd, ((peak - b) / peak) * 100); }
    return dd;
  }

  // Small seeded random generator so the Monte Carlo looks the same on every visit
  function rng(seedStr) {
    let h = 1779033703 ^ String(seedStr).length;
    for (let i = 0; i < seedStr.length; i++) { h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    let a = h >>> 0;
    return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const pctile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];

  // Resample the real trades (with replacement) 1,000 times: what else could this run have looked like?
  function monteCarlo(pnl, dep, seed, sims) {
    sims = sims || 1000;
    const n = pnl.length, rand = rng(seed || "mc");
    const K = Math.min(n, 240), xs = Array.from({ length: K + 1 }, (_, k) => Math.round((k / K) * n));
    const at = xs.map(() => new Float64Array(sims));
    const finals = new Float64Array(sims), dds = new Float64Array(sims);
    let lossCount = 0;
    for (let s = 0; s < sims; s++) {
      let cum = 0, peak = dep, dd = 0, k = 1;
      at[0][s] = 0;
      for (let i = 1; i <= n; i++) {
        cum += pnl[(rand() * n) | 0];
        const b = dep + cum;
        if (b > peak) peak = b;
        const d = peak > 0 ? ((peak - b) / peak) * 100 : 0;
        if (d > dd) dd = d;
        while (k < xs.length && xs[k] === i) at[k++][s] = (cum / dep) * 100;
      }
      finals[s] = (cum / dep) * 100; dds[s] = dd;
      if (cum < 0) lossCount++;
    }
    const bands = { p5: [], p25: [], p50: [], p75: [], p95: [] };
    at.forEach((arr) => {
      const sorted = Array.from(arr).sort((a, b) => a - b);
      bands.p5.push(pctile(sorted, 0.05)); bands.p25.push(pctile(sorted, 0.25)); bands.p50.push(pctile(sorted, 0.5));
      bands.p75.push(pctile(sorted, 0.75)); bands.p95.push(pctile(sorted, 0.95));
    });
    const fs = Array.from(finals).sort((a, b) => a - b), ds = Array.from(dds).sort((a, b) => a - b);
    return {
      xs, bands, sims,
      finalP5: pctile(fs, 0.05), finalP50: pctile(fs, 0.5), finalP95: pctile(fs, 0.95),
      ddP50: pctile(ds, 0.5), ddP95: pctile(ds, 0.95), lossProb: (lossCount / sims) * 100,
    };
  }

  const pctFmt = (v, dp) => (v > 0 ? "+" : "") + v.toFixed(dp === undefined ? 2 : dp) + "%";

  function themeColors() {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    return {
      dark, grid: dark ? "rgba(255,255,255,.08)" : "rgba(0,0,0,.07)", zero: dark ? "rgba(255,255,255,.28)" : "rgba(0,0,0,.25)",
      text: dark ? "#94a3b8" : "#64748b", up: dark ? "#10b981" : "#059669", down: dark ? "#f43f5e" : "#dc2626",
      blue: dark ? "#38bdf8" : "#0284c7", bg: dark ? "#141d2e" : "#ffffff", ink: dark ? "#f1f5f9" : "#0f172a",
    };
  }

  // Generic line chart: x = 0..xMax, optional shaded bands, hover read-out
  function drawChart(canvas, cfg, hoverX) {
    if (!canvas) return;
    canvas._cfg = cfg;
    const ctx = canvas.getContext("2d"), dpr = window.devicePixelRatio || 1, rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    canvas.width = rect.width * dpr; canvas.height = rect.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const C = themeColors();
    let lo = 0, hi = 0;
    cfg.series.forEach((s) => s.y.forEach((v) => { if (v < lo) lo = v; if (v > hi) hi = v; }));
    (cfg.bands || []).forEach((b) => { b.lo.forEach((v) => { if (v < lo) lo = v; }); b.hi.forEach((v) => { if (v > hi) hi = v; }); });
    const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
    const span = hi - lo, dp = span < 2 ? 2 : span < 20 ? 1 : 0;
    ctx.font = "11px 'JetBrains Mono', monospace";
    const W = rect.width, H = rect.height;
    const pl = Math.ceil(Math.max(ctx.measureText(pctFmt(lo, dp)).width, ctx.measureText(pctFmt(hi, dp)).width)) + 14, pr = 14, pt = 12, pb = 24;
    const cw = W - pl - pr, ch = H - pt - pb, xMax = cfg.xMax || 1;
    const X = (x) => pl + (x / xMax) * cw, Y = (v) => pt + ch - ((v - lo) / span) * ch;
    cfg._geo = { pl, cw, xMax, X, Y };
    ctx.clearRect(0, 0, W, H);

    ctx.strokeStyle = C.grid; ctx.fillStyle = C.text; ctx.textAlign = "right"; ctx.lineWidth = 1;
    for (let s = 0; s <= 4; s++) {
      const v = lo + (span / 4) * s, y = Y(v);
      ctx.beginPath(); ctx.moveTo(pl, y); ctx.lineTo(W - pr, y); ctx.stroke();
      ctx.fillText(pctFmt(v, dp), pl - 6, y + 4);
    }
    if (lo < 0 && hi > 0) { ctx.strokeStyle = C.zero; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(pl, Y(0)); ctx.lineTo(W - pr, Y(0)); ctx.stroke(); ctx.setLineDash([]); }
    ctx.textAlign = "left"; ctx.fillText(cfg.xStart || "0", pl, H - 6);
    ctx.textAlign = "right"; ctx.fillText(cfg.xEnd || String(xMax), W - pr, H - 6);

    (cfg.bands || []).forEach((b) => {
      ctx.beginPath();
      b.x.forEach((x, i) => (i ? ctx.lineTo(X(x), Y(b.hi[i])) : ctx.moveTo(X(x), Y(b.hi[i]))));
      for (let i = b.x.length - 1; i >= 0; i--) ctx.lineTo(X(b.x[i]), Y(b.lo[i]));
      ctx.closePath(); ctx.fillStyle = b.fill; ctx.fill();
    });

    cfg.series.forEach((s) => {
      const xs = s.x || s.y.map((_, i) => i);
      if (s.area) {
        const g = ctx.createLinearGradient(0, pt, 0, pt + ch);
        g.addColorStop(0, s.area); g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.beginPath(); ctx.moveTo(X(xs[0]), Y(0));
        s.y.forEach((v, i) => ctx.lineTo(X(xs[i]), Y(v)));
        ctx.lineTo(X(xs[xs.length - 1]), Y(0)); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
      }
      ctx.beginPath();
      s.y.forEach((v, i) => (i ? ctx.lineTo(X(xs[i]), Y(v)) : ctx.moveTo(X(xs[i]), Y(v))));
      ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 1.8; ctx.setLineDash(s.dash || []); ctx.stroke(); ctx.setLineDash([]);
    });

    if (hoverX !== undefined && hoverX !== null && cfg.hover) {
      const x = Math.max(0, Math.min(xMax, Math.round(hoverX)));
      const lines = cfg.hover(x);
      if (lines && lines.length) {
        const hx = X(x);
        ctx.strokeStyle = C.zero; ctx.beginPath(); ctx.moveTo(hx, pt); ctx.lineTo(hx, pt + ch); ctx.stroke();
        cfg.series.filter((s) => s.dot).forEach((s) => {
          const xs = s.x || s.y.map((_, i) => i);
          let j = 0; while (j < xs.length - 1 && xs[j + 1] <= x) j++;
          ctx.beginPath(); ctx.arc(X(xs[j]), Y(s.y[j]), 3.5, 0, Math.PI * 2); ctx.fillStyle = s.color; ctx.fill();
        });
        ctx.font = "11px 'JetBrains Mono', monospace";
        const bw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16, bh = lines.length * 16 + 10;
        let bx = hx + 10; if (bx + bw > W - pr) bx = hx - bw - 10;
        const by = pt + 6;
        ctx.fillStyle = C.bg; ctx.strokeStyle = C.zero; ctx.fillRect(bx, by, bw, bh); ctx.strokeRect(bx, by, bw, bh);
        ctx.fillStyle = C.ink; ctx.textAlign = "left";
        lines.forEach((l, i) => ctx.fillText(l, bx + 8, by + 18 + i * 16));
      }
    }

    if (!canvas._hoverBound) {
      canvas._hoverBound = true;
      const move = (e) => {
        const c = canvas._cfg; if (!c || !c._geo) return;
        const r = canvas.getBoundingClientRect(), px = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
        drawChart(canvas, c, ((px - c._geo.pl) / c._geo.cw) * c._geo.xMax);
      };
      canvas.addEventListener("mousemove", move);
      canvas.addEventListener("touchmove", move, { passive: true });
      canvas.addEventListener("mouseleave", () => drawChart(canvas, canvas._cfg));
    }
  }

  // Charts are shown as screenshots from the source reports (inside the article text),
  // so the site no longer draws its own. Set to true to bring the drawn charts back.
  const DRAW_CHARTS = false;

  function chartsHtml(p) {
    if (!DRAW_CHARTS) return "";
    const s = equitySeries(p);
    if (!s) return "";
    const dd = maxDrawdownPct(s.bal), end = s.pct[s.pct.length - 1];
    let html = `<div class="curve-box">
      <div class="curve-title">Equity Curve · % of ${num(p.chart_capital) ? fmtPlain(num(p.chart_capital), p.currency) + " account" : "Starting Balance"}${s.perTrade ? ` · every trade (${s.pnl.length})` : ""}</div>
      <canvas id="equityChart" class="chart-canvas"></canvas>
      <div class="chart-stats"><span>End <b class="${end >= 0 ? "val-green" : "val-red"}">${pctFmt(end)}</b></span><span>Max drawdown <b class="val-amber">-${dd.toFixed(2)}%</b></span>${s.perTrade ? `<span>Best trade <b class="val-green">${pctFmt((Math.max(...s.pnl) / s.dep) * 100, 3)}</b></span><span>Worst trade <b class="val-red">${pctFmt((Math.min(...s.pnl) / s.dep) * 100, 3)}</b></span>` : ""}<span class="chart-tip">Hover the chart for each ${s.perTrade ? "trade" : "point"}</span></div>
    </div>`;
    if (s.perTrade && s.pnl.length >= 20) {
      html += `<div class="curve-box">
        <div class="curve-title">Monte Carlo · 1,000 resampled runs of these ${s.pnl.length} trades</div>
        <canvas id="mcChart" class="chart-canvas"></canvas>
        <div class="chart-legend"><span><i style="background:var(--mc-outer)"></i>5–95% of runs</span><span><i style="background:var(--mc-inner)"></i>25–75%</span><span><i class="line" style="border-color:var(--accent-blue)"></i>Median</span><span><i class="line" style="border-color:var(--text-main)"></i>Actual</span></div>
        <div id="mcStats" class="report-grid" style="margin-top:12px;"></div>
        <p class="chart-note">Each run draws ${s.pnl.length} trades at random (with replacement) from the real results, to show the range of outcomes and drawdowns this edge could produce.</p>
      </div>`;
    }
    return html;
  }

  function drawCharts(p) {
    if (!DRAW_CHARTS) return;
    const s = equitySeries(p);
    if (!s) return;
    const C = themeColors(), up = s.pct[s.pct.length - 1] >= 0;
    const eq = document.getElementById("equityChart");
    drawChart(eq, {
      xMax: s.pct.length - 1, xStart: s.perTrade ? "Trade 0" : "Start", xEnd: s.perTrade ? `Trade ${s.pct.length - 1}` : "End",
      series: [{ y: s.pct, color: up ? C.up : C.down, area: up ? (C.dark ? "rgba(16,185,129,.22)" : "rgba(5,150,105,.14)") : (C.dark ? "rgba(244,63,94,.2)" : "rgba(220,38,38,.1)"), dot: true, width: s.pct.length > 300 ? 1.4 : 2 }],
      hover: (i) => s.perTrade
        ? (i === 0 ? ["Start", "0.00%"] : [`Trade #${i}`, `This trade: ${pctFmt((s.pnl[i - 1] / s.dep) * 100, 3)} (${fmtMoney(s.pnl[i - 1], p.currency)})`, `Equity: ${pctFmt(s.pct[i])}`])
        : [`Point ${i}`, `Equity: ${pctFmt(s.pct[i])}`],
    });
    const mcEl = document.getElementById("mcChart");
    if (!mcEl || !s.perTrade || s.pnl.length < 20) return;
    if (!p._mc) p._mc = monteCarlo(s.pnl, s.dep, p.id);
    const m = p._mc;
    const root = getComputedStyle(document.documentElement);
    drawChart(mcEl, {
      xMax: s.pnl.length, xStart: "Trade 0", xEnd: `Trade ${s.pnl.length}`,
      bands: [
        { x: m.xs, lo: m.bands.p5, hi: m.bands.p95, fill: root.getPropertyValue("--mc-outer").trim() || "rgba(2,132,199,.10)" },
        { x: m.xs, lo: m.bands.p25, hi: m.bands.p75, fill: root.getPropertyValue("--mc-inner").trim() || "rgba(2,132,199,.22)" },
      ],
      series: [
        { x: m.xs, y: m.bands.p50, color: C.blue, width: 1.6, dash: [5, 4] },
        { y: s.pct, color: C.ink, width: 1.6, dot: true },
      ],
      hover: (x) => {
        let j = 0; while (j < m.xs.length - 1 && m.xs[j + 1] <= x) j++;
        return [`After ${m.xs[j]} trades`, `95%: ${pctFmt(m.bands.p95[j])}`, `Median: ${pctFmt(m.bands.p50[j])}`, `5%: ${pctFmt(m.bands.p5[j])}`, `Actual: ${pctFmt(s.pct[Math.min(x, s.pct.length - 1)])}`];
      },
    });
    const st = document.getElementById("mcStats");
    if (st) {
      const card = (l, v, c) => `<div class="metric-card"><span class="label">${l}</span><span class="val ${c || ""}">${v}</span></div>`;
      st.innerHTML = card("Median result", pctFmt(m.finalP50), m.finalP50 >= 0 ? "val-green" : "val-red") +
        card("5% worst / 5% best", `${pctFmt(m.finalP5, 1)} / ${pctFmt(m.finalP95, 1)}`) +
        card("Chance of a loss", m.lossProb.toFixed(1) + "%", m.lossProb > 50 ? "val-red" : "val-amber") +
        card("Median max DD", "-" + m.ddP50.toFixed(2) + "%", "val-amber") +
        card("Bad-case max DD (95%)", "-" + m.ddP95.toFixed(2) + "%", "val-red");
    }
  }

  // ---------- theme ----------
  const THEME_KEY = "mt5_journal_theme_v2";
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  const SUN = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>`;
  const MOON = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>`;
  function setTheme(t) {
    document.documentElement.setAttribute("data-theme", t);
    const icon = $("#themeIcon");
    if (icon) icon.innerHTML = t === "dark" ? SUN : MOON;
  }

  // ---------- toast ----------
  let toastTimer;
  function toast(msg, ms) {
    const el = $("#toast");
    if (!el) return;
    el.innerText = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), ms || 3200);
  }

  // ---------- the feed (search, filters, tags, sort) ----------
  function createFeed(options) {
    const opts = Object.assign({ admin: false, onEdit: null }, options);
    const state = { posts: [], filter: "all", tag: null, q: "", sort: "date-desc", active: null };

    const feedEl = $("#postsFeed"), countEl = $("#postsCount"), tagsEl = $("#tagsBar"), metricsEl = $("#metricsStrip");
    const modal = $("#postModal");

    function visiblePosts() { return opts.admin ? state.posts : state.posts.filter((p) => !p.draft); }

    function renderMetrics() {
      if (!metricsEl) return;
      const list = visiblePosts();
      if (!list.length) { metricsEl.innerHTML = ""; return; }
      const bt = list.filter((p) => p.type === "backtest"), op = list.filter((p) => p.type === "optimization");
      const wrs = list.map((p) => num(p.win_rate)).filter((n) => n !== null);
      const pfs = list.map((p) => num(p.profit_factor)).filter((n) => n !== null);
      const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
      const card = (l, v, c) => `<div class="metric-card"><span class="label">${l}</span><span class="val ${c || ""}">${v}</span></div>`;
      metricsEl.innerHTML = card("Articles", list.length) + card("Backtests", bt.length) + card("Optimizations", op.length) +
        (wrs.length ? card("Avg Win Rate", avg(wrs).toFixed(1) + "%", "val-blue") : "") +
        (pfs.length ? card("Avg Profit Factor", avg(pfs).toFixed(2), avg(pfs) >= 1 ? "val-green" : "val-red") : "");
    }

    function renderTags() {
      if (!tagsEl) return;
      const counts = {};
      visiblePosts().forEach((p) => p.tags.forEach((t) => (counts[t] = (counts[t] || 0) + 1)));
      const tags = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || a.localeCompare(b));
      tagsEl.innerHTML = tags.map((t) => `<button type="button" class="tag-chip ${state.tag === t ? "active" : ""}" data-tag="${esc(t)}">#${esc(t)} <span style="opacity:.6; margin-left:4px;">${counts[t]}</span></button>`).join("");
    }

    function filtered() {
      const q = state.q;
      const list = visiblePosts().filter((p) => {
        if (state.filter !== "all" && p.type !== state.filter) return false;
        if (state.tag && !p.tags.includes(state.tag)) return false;
        if (q) {
          const hay = [p.title, p.symbol, p.ea_name, p.summary, p.timeframe, p.tags.join(" "), p.content].join(" ").toLowerCase();
          if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
        }
        return true;
      });
      const by = {
        "date-desc": (a, b) => String(b.date).localeCompare(String(a.date)) || String(b.updated || "").localeCompare(String(a.updated || "")),
        "date-asc": (a, b) => String(a.date).localeCompare(String(b.date)),
        "pf-desc": (a, b) => (num(b.profit_factor) ?? -1) - (num(a.profit_factor) ?? -1),
        "winrate-desc": (a, b) => (num(b.win_rate) ?? -1) - (num(a.win_rate) ?? -1),
        "dd-asc": (a, b) => (num(a.max_drawdown_percent) ?? 999) - (num(b.max_drawdown_percent) ?? 999),
      };
      return list.sort(by[state.sort] || by["date-desc"]);
    }

    function render() {
      renderMetrics();
      renderTags();
      const list = filtered();
      if (countEl) countEl.innerText = `${list.length} ${list.length === 1 ? "Record" : "Records"} Found${state.tag ? " · #" + state.tag : ""}`;
      if (!visiblePosts().length) {
        feedEl.innerHTML = `<div class="empty-box" style="padding:56px 24px; border:1px dashed var(--border-color); background:var(--bg-card);">
          <h3 style="font-size:1.15rem; font-weight:700; margin-bottom:8px;">${opts.admin ? "Your Journal is Ready" : "No Articles Published Yet"}</h3>
          <p style="color:var(--text-muted); font-size:0.92rem; max-width:460px; margin:0 auto 20px; line-height:1.6;">${opts.admin
            ? "Write your first article, drop an MT5 Strategy Tester report, or import your old site."
            : "Trading logs, optimization studies, and backtest results are in progress. Check back soon!"}</p>
          ${opts.admin ? `<button type="button" class="btn btn-primary" data-action="new">+ Write First Article / Study</button>` : ""}</div>`;
        return;
      }
      if (!list.length) {
        feedEl.innerHTML = `<div class="empty-box" style="padding:48px 20px;"><h4 style="font-size:1.05rem; font-weight:600; margin-bottom:6px;">No Matching Articles Found</h4>
          <p style="color:var(--text-muted); font-size:0.88rem;">Try a different keyword, or clear your filters.</p></div>`;
        return;
      }
      feedEl.innerHTML = groupRows(list).map((row) => row.length === 1 ? cardHtml(row[0], opts) : pairHtml(row, opts)).join("");
    }

    function open(id, fromHash) {
      const post = state.posts.find((p) => p.id === id);
      if (!post || (!opts.admin && post.draft)) return false;
      state.active = post.id;
      if (!fromHash && location.hash !== "#" + post.id) history.pushState(null, "", "#" + encodeURIComponent(post.id));
      $("#modalTitle").innerText = post.title;
      $("#modalBadges").innerHTML = typeBadges(post);
      $("#modalDate").innerHTML = `${esc(fmtDate(post.date))} · ${readMinutes(post.content)} min read${post.updated ? ` · updated ${esc(fmtDate(String(post.updated).slice(0, 10)))}` : ""}`;
      $("#modalContentArea").innerHTML = readerHtml(post);
      modal.classList.add("active");
      $(".modal-scrollable", modal).scrollTop = 0;
      document.title = post.title + " — Thee Old Laptop Diary";
      requestAnimationFrame(() => drawCharts(post));
      return true;
    }

    function close(fromHash) {
      if (!modal.classList.contains("active")) return;
      modal.classList.remove("active");
      state.active = null;
      document.title = feed.baseTitle;
      if (!fromHash && location.hash) history.pushState(null, "", location.pathname + location.search);
    }

    function fromHash() {
      const id = decodeURIComponent(location.hash.replace(/^#/, ""));
      if (id && state.posts.length) { if (!open(id, true)) close(true); }
      else close(true);
    }

    function redrawChart() {
      const p = state.posts.find((x) => x.id === state.active);
      if (p) drawCharts(p);
    }

    // events
    const search = $("#searchInput");
    if (search) search.addEventListener("input", (e) => { state.q = e.target.value.toLowerCase().trim(); render(); });
    $$(".filter-pill").forEach((pill) => pill.addEventListener("click", () => {
      $$(".filter-pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      state.filter = pill.dataset.filter;
      render();
    }));
    const sortSel = $("#sortSelect");
    if (sortSel) sortSel.addEventListener("change", (e) => { state.sort = e.target.value; render(); });

    document.addEventListener("click", (e) => {
      const tagBtn = e.target.closest(".tag-chip[data-tag]");
      if (tagBtn) {
        e.stopPropagation();
        const t = tagBtn.dataset.tag;
        state.tag = state.tag === t ? null : t;
        if (modal.classList.contains("active")) close();
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      const editBtn = e.target.closest("[data-edit]");
      if (editBtn && opts.onEdit) { e.stopPropagation(); opts.onEdit(editBtn.dataset.edit); return; }
      const card = e.target.closest(".post-card");
      if (card && feedEl.contains(card)) open(card.dataset.id);
      if (e.target === modal) close();
    });
    feedEl.addEventListener("keydown", (e) => {
      const card = e.target.closest(".post-card");
      if (card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(card.dataset.id); }
    });
    window.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    window.addEventListener("popstate", fromHash);
    window.addEventListener("hashchange", fromHash);
    let rz; window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(redrawChart, 120); });

    const closeBtn = $("#closeModalBtn");
    if (closeBtn) closeBtn.addEventListener("click", () => close());
    const shareBtn = $("#sharePostBtn");
    if (shareBtn) shareBtn.addEventListener("click", () => {
      if (!state.active) return;
      const url = location.origin + location.pathname + "#" + encodeURIComponent(state.active);
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => toast("Direct link copied to clipboard!"), () => prompt("Copy this link:", url));
      else prompt("Copy this link:", url);
    });

    const themeBtn = $("#themeToggleBtn");
    setTheme(store(THEME_KEY) || "light");
    if (themeBtn) themeBtn.addEventListener("click", () => {
      const t = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      setTheme(t); store(THEME_KEY, t); redrawChart();
    });

    const feed = {
      state, render, open, close, baseTitle: document.title,
      setPosts(list) { const m = new Map(); (list || []).map(normalizePost).forEach((p) => m.set(p.id, p)); state.posts = Array.from(m.values()); render(); if (location.hash) fromHash(); },
      activeId() { return state.active; },
    };
    return feed;
  }

  window.Journal = {
    $, $$, esc, num, slugify, fmtMoney, fmtDate, wordCount, readMinutes, TYPES, VERDICTS,
    normalizePost, renderMarkdown, drawCharts, equitySeries, monteCarlo, createFeed, toast, store, safeUrl,
  };
})();
