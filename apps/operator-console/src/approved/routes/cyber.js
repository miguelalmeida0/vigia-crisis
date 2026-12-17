import { e } from "../ui/html.js";
import {
  providers,
  views,
  clocks,
  isPT,
  isIncident,
  isRansom,
  iso,
  since,
  status,
  select,
  matches,
  difference,
} from "../data/cyber.js";
const key = "vigia.cyber.desk.1";
const num = (n) => n.toLocaleString("en-US");
const pct = (n) =>
  n == null
    ? "Unscored"
    : n > 0 && n < 0.0001
      ? "<0.01%"
      : (100 * n).toFixed(2) + "%";
const link = (url, label) =>
  /^https:\/\//.test(url)
    ? `<a href="${e(url)}" target="_blank" rel="noopener noreferrer">${e(label)} ↗</a>`
    : e(label);
const date = (d) =>
  d
    ? new Date(d).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "Unknown";
const stamp = (d) =>
  d
    ? date(d) +
      (d.length > 10
        ? " · " + new Date(d).toISOString().slice(11, 16) + " UTC"
        : "")
    : "Unavailable";
const options = (items, chosen) =>
  items
    .map((x) => `<option ${chosen === x ? "selected" : ""}>${e(x)}</option>`)
    .join("");
const btn = (action, label, val = "", cls = "") =>
  `<button type="button" class="${cls}" data-cmd="${action}" data-value="${e(val)}">${label}</button>`;
const fact = (name, value) =>
  `<dt>${e(name)}</dt><dd>${e(value ?? "Unknown")}</dd>`;
const hints = {
  Overview:
    "Newest disclosures, advisories and catalog additions. Each row represents source evidence. Multiple records may concern the same event.",
  Incidents:
    "Compare breach records, regulatory notifications and issuer filings. Open a row for event, discovery and disclosure dates.",
  Exploitation:
    "CISA has evidence of exploitation. Check your product and version before concluding that a service is exposed.",
  Ransomware:
    "Washington notifications describe reported attacks. CISA entries describe vulnerabilities used in ransomware campaigns.",
  "Portugal & Europe":
    "Portuguese mentions, EU country domains, CERT-EU advisories and European assessments. A domain or mention alone does not establish local impact.",
  Changes:
    "Compare CISA releases and local revisions. Includes EPSS movements of at least 10 percentage points between saved score dates. Row dates remain source dates.",
  Watchlist:
    "Follow a record, organization, domain, vendor or exact product from its dossier. Matches flag possible relevance. No local compromise is inferred.",
  Cases:
    "Your investigations are saved in this browser. Each case keeps its decision, notes and the original source reference.",
};
function changeTable(r, feeds) {
  const fields = (changes) =>
    changes
      .map(
        (c) =>
          `<p><b>${e(c.field)}</b><br>${e(c.before ?? "Unknown")} → ${e(c.after ?? "Unknown")}</p>`,
      )
      .join("");
  return (
    (r.baseline?.length
      ? `<h3>Catalog comparison</h3>${date(feeds.Baseline.published)} → ${date(feeds.CISA.published)}${fields(r.baseline)}${link(feeds.Baseline.url, "Earlier release")}`
      : "") +
    [...r.history]
      .reverse()
      .map((x) => `<h3>Observed ${stamp(x.at)}</h3>${fields(x.changes)}`)
      .join("")
  );
}
function attribution() {
  return `<small>Breach metadata from ${link("https://haveibeenpwned.com/", "Have I Been Pwned")} · CC BY 4.0. EPSS by ${link("https://www.first.org/epss/", "FIRST")} and Empirical Security.</small>`;
}
function sources(feeds) {
  return Object.entries(feeds)
    .map(
      ([name, f]) =>
        `<article class="cy-source"><div><strong>${providers[name][0]}</strong><p>${providers[name][1]}</p>${f.url ? link(f.url, "Source") : ""}</div><div><b>${status(f)}</b><p>${e(f.disabled || f.error || (f.received ? num(f.count) + " entries" : "Awaiting response"))}</p>Every ${f.interval} min</div><div>Last successful check<br><strong>${stamp(f.received)}</strong><p>Source date · ${stamp(f.published)}</p>${f.digest ? `<details><summary>Snapshot SHA-256</summary>${e(f.digest)}</details>` : ""}</div></article>`,
    )
    .join("");
}

export function mountCyber(root) {
  let desk = { watch: [], cases: {} },
    snapshot,
    rows = [],
    page = 0,
    current,
    etag,
    busy = false,
    error = "",
    dead = false,
    storageError = false;
  try {
    desk = JSON.parse(localStorage.getItem(key)) || desk;
  } catch {
    storageError = true;
  }
  const save = () => {
    try {
      localStorage.setItem(key, JSON.stringify(desk));
      storageError = false;
    } catch {
      storageError = true;
    }
  };
  const query = new URLSearchParams(location.hash.split("?")[1]);
  let view = views.includes(query.get("view")) ? query.get("view") : "Overview";
  const defaults = () => ({
    q: "",
    source: "",
    sector: "",
    sort: "Latest",
    days: 0,
    date: "",
    pt: false,
  });
  let state = defaults(),
    chartSource = "CISA",
    selected = query.get("id"),
    list = [];
  const $ = (q) => root.querySelector(q);
  const sync = () => {
    const p = new URLSearchParams({ view });
    if (selected) p.set("id", selected);
    history.replaceState(null, "", "#/cyber?" + p);
  };
  root.innerHTML = `<div class="cy-top"></div><div class="cy-body"></div><dialog aria-labelledby="cy-title"></dialog>`;
  const dialog = $("dialog");
  const find = (id) => rows.find((r) => r.id === id);
  const count = (source, test) =>
    snapshot.feeds[source].received
      ? num(rows.filter((r) => r.source === source && test(r)).length)
      : "—";
  function header() {
    const feeds = Object.values(snapshot?.feeds || {}),
      checked = feeds.filter((f) => status(f) === "Checked").length;
    $(".cy-top").innerHTML =
      `<div class="cy-line"><span role="status">${e(error || (!snapshot ? "Connecting to the intelligence service…" : checked + " of " + feeds.length + " sources checked within schedule · " + stamp(snapshot.generated)))}</span>${btn("refresh", busy ? "Checking…" : "Check for updates")}</div>
 ${storageError ? '<p class="cy-warning">Storage unavailable. Changes may be lost when you leave.</p>' : ""}
 <nav aria-label="Cyber intelligence">${views.map((x) => `<button data-cmd="view" data-value="${x}" ${x === view ? 'aria-current="page"' : ""}>${x}${x === "Cases" ? " " + Object.keys(desk.cases).length : ""}</button>`).join("")}</nav>`;
  }
  function chart() {
    const bars = Array.from({ length: 30 }, (_, i) => ({
      date: iso(Date.now() - (29 - i) * 86400000),
      n: 0,
    }));
    for (const r of rows)
      if (r.source === chartSource) {
        const bar = bars.find((x) => x.date === r.date);
        if (bar) bar.n++;
      }
    const max = Math.max(1, ...bars.map((x) => x.n)),
      total = bars.reduce((sum, x) => sum + x.n, 0);
    const caption = {
      CISA: "Vulnerabilities added to CISA KEV",
      WA: "Cyberattack notifications submitted in Washington",
      HIBP: "Breaches added to Have I Been Pwned",
    }[chartSource];
    const metric = (value, label, target, source) =>
      btn(
        "metric",
        `<strong>${value}</strong>${label}`,
        target + "|" + source,
        "cy-metric",
      );
    return `<div class="cy-metrics">
 ${metric(
   count("CISA", (r) => since(r, 7)),
   "Added to KEV · 7 days",
   "Exploitation",
   "CISA",
 )}
 ${metric(
   count("HIBP", (r) => since(r, 30)),
   "Breaches indexed · 30 days",
   "Incidents",
   "HIBP",
 )}
 ${metric(
   count("WA", (r) => isRansom(r) && since(r, 30)),
   "Ransomware notices · 30 days",
   "Ransomware",
   "WA",
 )}
 ${metric(snapshot.feeds.Baseline.received ? count("CISA", (r) => r.baseline?.length) : "—", "Revised KEV records", "Changes", "CISA")}
 </div>
 <div class="cy-chart"><div class="cy-line"><div><h2>${caption}</h2><span>${snapshot.feeds[chartSource].received ? total + " records in 30 calendar days · " + status(snapshot.feeds[chartSource]) : "Coverage unavailable"}</span></div>
 <div class="cy-switch">${["CISA", "WA", "HIBP"].map((k) => btn("chart", { CISA: "Exploitation", WA: "Notifications", HIBP: "Breaches" }[k], k, k === chartSource ? "on" : "")).join("")}</div></div>
 ${snapshot.feeds[chartSource].received ? `<div class="cy-bars">${bars.map((b) => `<button title="${date(b.date)} · ${b.n}" aria-label="${date(b.date)}, ${b.n} records" data-cmd="bar" data-value="${b.date}" style="--height:${(b.n / max) * 75}%"><i>${b.n || ""}</i><span></span></button>`).join("")}</div><div class="cy-line">${[0, 14, 29].map((i) => `<span>${date(bars[i].date)}</span>`).join("")}</div>` : ""}
 </div>`;
  }
  function activity() {
    const f = snapshot.feeds.Radar,
      d = snapshot.radar;
    const network = Object.entries(snapshot.network || {}).sort(([a], [b]) =>
      b.localeCompare(a),
    );
    return `<h2>Network activity · SANS Internet Storm Center</h2><p>${status(snapshot.feeds.ISC)} · Reported packets and distinct IP addresses. These counts do not measure successful attacks. ${link("https://isc.sans.edu/api/#dailysummary", "ISC")} · CC BY-NC-SA 4.0</p>
 ${network.map(([d, x]) => `<details><summary>${date(d)} ${d === iso(Date.now()) ? "(partial)" : ""} · ${num(x.records)} packets</summary>${num(x.sources)} source IPs · ${num(x.targets)} destination IPs</details>`).join("")}
 <h2>Layer 7 attacks observed by Cloudflare</h2><p>${e(f.disabled || f.error || status(f))}. This series measures activity on Cloudflare’s network. Service impact and attacker location are unknown.</p>${
   f.received
     ? `<p>Global · ${e(d.normalization)} · ${e(d.units.map((x) => x.value).join(", "))} · ${stamp(f.published)}</p>${d.times
         .map(
           (t, i) =>
             `<p class="cy-line">${stamp(t)} <b>${e(d.values[i])}</b></p>`,
         )
         .reverse()
         .join("")}`
     : `<p>Connect CLOUDFLARE_RADAR_TOKEN on the server to view measured activity. ${link("https://developers.cloudflare.com/radar/", "Radar documentation")}</p>`
 }`;
  }
  function render() {
    header();
    const body = $(".cy-body");
    if (!snapshot || !rows.length) {
      body.innerHTML = `<h2>${error ? "Intelligence unavailable" : "Collecting primary evidence"}</h2><p>${error ? "Check the collector and retry." : "Records appear as each source responds."}</p>${snapshot ? sources(snapshot.feeds) : '<div class="cy-loading"></div>'}`;
      return;
    }
    if (view === "Sources" || view === "Activity") {
      body.innerHTML =
        (view === "Sources" ? sources(snapshot.feeds) : activity()) +
        attribution();
      return;
    }
    const sectors = [
      ...new Set(rows.map((r) => r.sector).filter(Boolean)),
    ].sort();
    const base = select(rows, view, { ...defaults(), cases: desk.cases });
    const sourcesHere = [...new Set(base.map((r) => r.source))].sort();
    body.innerHTML = `${view === "Overview" ? chart() : ""}<div class="cy-line"><h2>${view === "Overview" ? "Latest developments" : view}</h2>${btn("export", "Export evidence ↓")}</div>
 <p>${hints[view]}</p>
 ${view === "Changes" ? `<p>Catalog comparison · ${date(snapshot.feeds.Baseline.published)} → ${date(snapshot.feeds.CISA.published)}</p>` : ""}
 ${view === "Watchlist" ? watchEditor() : ""}
 ${
   view === "Cases"
     ? Object.entries(desk.cases)
         .filter(([id]) => !find(id))
         .map(
           ([id, c]) =>
             `<p>${e(c.title)} · Outside current coverage · ${e(c.status)} · ${e(c.note)} ${link(c.url, "Original")} ${btn("removeCase", "Remove", id)}</p>`,
         )
         .join("")
     : ""
 }
 <div class="cy-filters">
 <input type="search" aria-label="Search records" placeholder="Search organization, product or CVE" value="${e(state.q)}">
 ${sourcesHere.length > 1 ? `<select aria-label="Source" data-filter="source"><option value="">All sources</option>${options(sourcesHere, state.source)}</select>` : ""}
 ${base.some((r) => r.sector) ? `<select aria-label="Reported sector" data-filter="sector"><option value="">All sectors</option>${options(sectors, state.sector)}</select>` : ""}
 <select aria-label="Period" data-filter="days"><option value="0">All dates</option>${[7, 30, 90, 365].map((n) => `<option value="${n}" ${n == state.days ? "selected" : ""}>Last ${n} days</option>`).join("")}</select>
 <select aria-label="Sort" data-filter="sort">${options(["Latest", "Watched first", ...(base.some((r) => r.score != null) ? ["EPSS"] : []), ...(base.some((r) => r.occurred) ? ["Event date"] : [])], state.sort)}</select>
 ${view === "Portugal & Europe" ? btn("pt", "Portugal only", "", state.pt ? "on" : "") : ""}
 ${btn("clear", "Reset")}</div>
 <div class="cy-results"></div>${attribution()}`;
    results();
  }
  function results() {
    list = select(rows, view, { ...state, cases: desk.cases });
    const chunk = list.slice(page * 25, page * 25 + 25);
    $(".cy-results").innerHTML =
      `<div class="cy-line"><span aria-live="polite">${num(list.length)} records ${state.date ? "· " + date(state.date) : ""}</span><span>${page ? btn("back", "← Previous") : ""} ${(page + 1) * 25 < list.length ? btn("next", "Next 25 →") : ""}</span></div>
 ${chunk.length ? `<div class="cy-row cy-label"><span>Source date</span><span>Organization or subject</span><span>Evidence</span><span>Source</span></div>` : "<p>No matching records in available sources. Check filters and source coverage.</p>"}
 ${chunk
   .map(
     (r) => `<button class="cy-row" data-cmd="open" data-value="${e(r.id)}">
 <span>${date(r.date)}<small>${clocks[r.source]}</small></span>
 <span><b>${e(r.title)}</b><small>${e(view === "Changes" && r.baseline?.length ? r.baseline.map((c) => c.field + ": " + c.before + " → " + c.after).join(" · ") : r.label)}</small></span>
 <span><b>${e(r.source === "CISA" ? r.id : r.kind)}</b><small>${e(r.matches.length ? "Following" : desk.cases[r.id]?.status || (isPT(r) ? "Portugal signal" : r.sector || r.domain || (r.source === "CISA" ? "EPSS " + pct(r.score) : "")))}</small></span><span>${e(r.source)} ›</span></button>`,
   )
   .join("")}`;
  }

  function watchEditor() {
    return `<form class="cy-filters" id="cy-watch"><select name="type" aria-label="Match by">${options(["Product", "Vendor", "Organization", "Domain"])}</select><input name="value" required maxlength="200" placeholder="Exact name from a source" aria-label="Exact name"><input name="service" maxlength="120" placeholder="Dependent service (optional)" aria-label="Dependent service"><button>Add to watchlist</button></form>
 ${desk.watch.map((w, i) => `<div class="cy-line"><span>${e(w.type + " · " + w.value)} ${w.service ? "→ " + e(w.service) : ""} · ${rows.filter((r) => r.matches.includes(w)).length} matches</span>${btn("unwatch", "Remove", i)}</div>`).join("")}`;
  }
  function follow(type, value, service = "") {
    if (
      !desk.watch.some(
        (w) => w.type === type && w.value === value && w.service === service,
      )
    )
      desk.watch.push({ type, value, service });
    save();
    index();
  }
  function open(id) {
    const r = find(id);
    if (!r) return;
    current = r;
    selected = id;
    sync();
    const f = snapshot.feeds[r.source],
      feeds = snapshot.feeds,
      c = desk.cases[id];
    const related = rows
      .filter(
        (x) =>
          x.id !== id &&
          ((r.product && r.title === x.title) ||
            (isIncident(r) && r.title.toLowerCase() === x.title.toLowerCase())),
      )
      .slice(0, 8);
    const followList = [
      ["Record", id],
      ["Vendor", r.vendor],
      ["Product", r.product],
      ["Organization", isIncident(r) && r.title],
      ["Domain", r.domain],
    ].filter((x) => x[1]);
    dialog.innerHTML = `<div class="cy-line cy-close"><b>${e(providers[r.source][0])} · ${e(r.kind)}</b>${btn("close", "Close ×")}</div>
 <h2 id="cy-title">${e(r.title)}</h2><p>${e(r.label)}</p>
 ${r.matches.map((m) => `<p class="cy-notice">Watchlist match · ${e(m.type)} · ${e(m.value)} ${m.service ? "→ " + e(m.service) : ""}</p>`).join("")}
 ${
   r.source === "CISA"
     ? `<h3>${e(r.id)} · Exploitation confirmed</h3><p>${e(r.action)}</p>
 <dl>${fact("Known ransomware use", r.ransomware)}${fact("US federal due date", date(r.due))}${fact("EPSS · next 30 days", pct(r.score))}${fact("Score date", date(feeds.FIRST.published))}${r.previous != null ? fact("Previous · " + date(r.previousDate), pct(r.previous)) : ""}</dl>
 <p>EPSS estimates the chance of observed exploitation anywhere. Your exposure depends on the installed version and controls.</p>
 ${r.ms ? `<details><summary>Microsoft · ${r.ms.products.length} product entries · ${r.ms.guidance} remediation entries</summary>${r.ms.products.map((p) => `<p>${e(p)}</p>`).join("")}${link("https://msrc.microsoft.com/update-guide/vulnerability/" + id, "Review Microsoft guidance")}</details>` : ""}`
     : ""
 }
 ${isIncident(r) ? `<h3>Reported consequences</h3><p>${e(r.impact || "See issuer disclosure for scope.")}</p><p>Service disruption and recovery are unverified in this record.</p><dl>${r.domain ? fact("Domain", r.domain) + fact("Data categories", r.classes.join(", ")) : ""}${r.sector ? fact("Sector", r.sector) : ""}</dl>` : ""}
 <h3>Timeline</h3><dl>${isIncident(r) ? fact(r.domain ? "Approximate breach date" : "Event start", date(r.occurred)) + fact("Detected", date(r.detected)) : ""}${r.reported ? fact("Report date", date(r.reported)) : ""}${fact(clocks[r.source], date(r.date))}${fact("Last collected", stamp(f.received))}</dl>
 ${r.filings?.map((x) => `<p>${link(x.url, x.form + " · " + date(x.date))}</p>`).join("") || link(r.url, "Inspect original record")}
 <p>${providers[r.source][1]}</p>
 ${changeTable(r, feeds)}
 <h3>Follow evidence</h3><div class="cy-filters">${followList.map(([type, val]) => btn("watch", desk.watch.some((w) => w.type === type && w.value === val) ? "Following " + type.toLowerCase() : "+ " + type, type)).join("")}</div><span role="status" id="cy-saved"></span>
 <form id="cy-case"><h3>Investigation</h3><label>Review status <select name="status">${options(["Needs review", "In review", "Action taken", "Closed"], c?.status)}</select></label>
 <textarea name="note" aria-label="Case notes" maxlength="3000" placeholder="Decision, owner and next step">${e(c?.note)}</textarea>
 <div class="cy-line"><button>${c ? "Save changes" : "Open case"}</button>${c ? btn("removeCase", "Remove case", id) : ""}<small>Saved on this browser only</small></div></form>
 ${related.length ? `<h3>Same name or product</h3><p>Separate records. A shared cause is unverified.</p>${related.map((x) => btn("open", e(date(x.date) + " · " + x.label), x.id)).join("")}` : ""}
 <details><summary>Evidence identity</summary>${e(id)}<p>Normalized source snapshot SHA-256</p>${e(f.digest)}</details>${attribution()}`;
    dialog.followList = followList;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    dialog.querySelector("button").focus();
  }
  function index() {
    rows = snapshot.rows.map((r) => ({
      ...r,
      matches: matches(r, desk.watch),
      search: [
        r.id,
        r.title,
        r.label,
        r.sector,
        r.domain,
        r.kind,
        ...(r.ms?.products || []),
      ]
        .join(" ")
        .normalize("NFKC")
        .toLowerCase(),
    }));
  }
  const reset = () => {
    state = defaults();
    page = 0;
  };
  function exportData() {
    const data = {
      generated: snapshot.generated,
      feeds: snapshot.feeds,
      attribution:
        "Have I Been Pwned https://haveibeenpwned.com/ CC BY 4.0 · FIRST EPSS / Empirical Security",
      records: list.map(({ search, matches, ...r }) => r),
    };
    const a = document.createElement("a");
    a.download = "vigia-cyber-" + iso(Date.now()) + ".json";
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  dialog.onclose = () => {
    selected = null;
    sync();
    if (current)
      Array.from(root.querySelectorAll(".cy-row"))
        .find((x) => x.dataset.value === current.id)
        ?.focus({ preventScroll: true });
  };
  root.onsubmit = (event) => {
    event.preventDefault();
    const form = event.target,
      d = Object.fromEntries(new FormData(form));
    if (form.id === "cy-watch" && d.value.trim())
      follow(d.type, d.value.trim(), d.service.trim());
    if (form.id === "cy-case") {
      desk.cases[current.id] = {
        ...d,
        title: current.title,
        url: current.url,
        updated: new Date().toISOString(),
      };
      save();
      dialog.close();
    }
    render();
  };
  root.onclick = (event) => {
    const b = event.target.closest("[data-cmd]");
    if (!b) return;
    const { cmd, value: v } = b.dataset;
    switch (cmd) {
      case "view":
        view = v;
        reset();
        sync();
        break;
      case "clear":
        reset();
        break;
      case "pt":
        state.pt = !state.pt;
        page = 0;
        break;
      case "chart":
        chartSource = v;
        break;
      case "metric": {
        reset();
        [view, state.source] = v.split("|");
        state.revised = view === "Changes";
        state.days = view === "Changes" ? 0 : view === "Exploitation" ? 7 : 30;
        sync();
        break;
      }
      case "bar":
        reset();
        view = chartSource === "CISA" ? "Exploitation" : "Incidents";
        state.source = chartSource;
        state.date = v;
        sync();
        break;
      case "open":
        return open(v);
      case "close":
        return dialog.close();
      case "refresh":
        return load();
      case "export":
        return exportData();
      case "watch": {
        const pair = dialog.followList.find((x) => x[0] === v);
        follow(...pair);
        b.textContent = "Following " + v.toLowerCase();
        $("#cy-saved").textContent = storageError
          ? "Unable to save permanently"
          : "Saved to watchlist";
        render();
        return;
      }
      case "unwatch":
        desk.watch.splice(Number(v), 1);
        save();
        index();
        page = 0;
        break;
      case "removeCase":
        if (!confirm("Remove this investigation and its local notes?")) return;
        delete desk.cases[v];
        save();
        dialog.close();
        page = 0;
        break;
      case "back":
        page--;
        break;
      case "next":
        page++;
        break;
    }
    render();
    if (["next", "back"].includes(cmd)) $(".cy-results button.cy-row")?.focus();
    else
      Array.from(root.querySelectorAll("[data-cmd]"))
        .find((x) => x.dataset.cmd === cmd && x.dataset.value === v)
        ?.focus({ preventScroll: true });
  };
  root.oninput = (event) => {
    if (event.target.type === "search") {
      state.q = event.target.value;
      page = 0;
      results();
    }
  };
  root.onchange = (event) => {
    const k = event.target.dataset.filter;
    if (k) {
      state[k] = event.target.value;
      if (k === "days") {
        state.days = Number(state.days);
        state.date = "";
      }
      page = 0;
      results();
    }
  };
  async function load() {
    if (busy || dead) return;
    busy = true;
    header();
    let changed = false;
    try {
      const res = await fetch("/backend/api/cyber", {
        headers: etag ? { "If-None-Match": etag } : {},
        signal: AbortSignal.timeout(15000),
      });
      if (res.status !== 304) {
        if (!res.ok) throw Error();
        const data = await res.json();
        if (data.schema !== 1 || !Array.isArray(data.rows) || !data.feeds)
          throw Error();
        snapshot = data;
        etag = res.headers.get("etag");
        index();
        changed = true;
      }
      error = "";
    } catch {
      error = snapshot
        ? "Connection interrupted · showing saved records"
        : "Waiting for the cyber collector. Retrying automatically.";
    } finally {
      busy = false;
    }
    if (dead) return;
    if (changed || !snapshot) {
      render();
      if (selected && !dialog.open) {
        if (find(selected)) open(selected);
        else if (rows.length)
          $(".cy-body").insertAdjacentHTML(
            "afterbegin",
            "<p>Selected record unavailable in this snapshot.</p>",
          );
      }
    } else header();
  }
  load();
  let last = 0;
  const interval = setInterval(() => {
    if (snapshot && rows.length && Date.now() - last < 60000) return;
    if (
      !dialog.open &&
      !root.querySelector("input:focus,textarea:focus") &&
      !$("#cy-watch input:valid:not(:placeholder-shown)") &&
      !document.hidden
    ) {
      last = Date.now();
      load();
    }
  }, 3000);
  return () => {
    dead = true;
    clearInterval(interval);
    dialog.onclose = null;
    dialog.close();
  };
}
