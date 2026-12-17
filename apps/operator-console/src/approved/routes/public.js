import { e } from "../ui/html.js";
import { distance, related, timeOf, coordinates } from "../data/public.js";

export const routes = [
  [
    "command-overview",
    "Command Overview",
    "Priority reports and current coverage across Europe",
    "home",
  ],
  [
    "europe",
    "Crisis Monitor",
    "European public feeds and global bulletins",
    "globe",
  ],
  ["cyber", "Cyber Intelligence", "Track disclosures, exploited vulnerabilities and changes to the evidence", "shield"],
  [
    "incidents",
    "Incidents",
    "Triage reported events, warnings and disruptions",
    "file",
  ],
  [
    "incident-detail",
    "Incident Detail",
    "Source evidence, timing and nearby reports",
    "map",
  ],
  [
    "fire-activity",
    "Fire Activity",
    "Fire reports, response figures and station observations",
    "flame",
  ],
  [
    "response-access",
    "Response & Access",
    "Reference facilities and reported transport disruptions",
    "target",
  ],
  [
    "national-awareness",
    "National Awareness",
    "Portugal · district warnings, fire activity and infrastructure",
    "layers",
  ],
  [
    "reports-analytics",
    "Reports & Analytics",
    "Coverage, report mix and source health",
    "chart",
  ],
];
export const number = (n) => n.toLocaleString("en-GB");
export function stamp(v) {
  if (!v) return "Time unavailable";
  const t = timeOf(v);
  if (!Number.isFinite(t)) return e(v);
  if (v.length === 10) return e(v);
  if (!/(Z|[+-]\d\d:\d\d)$/.test(v))
    return e(v.replace("T", " ")) + " · source time";
  return new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC";
}
export function external(url, label) {
  return /^https:\/\//.test(url)
    ? `<a class="out" target="_blank" rel="noopener noreferrer" href="${e(url)}">${e(label)} ↗</a>`
    : e(label);
}
export const detailLink = (a) =>
  "#/incident-detail?report=" + encodeURIComponent(a.id);
const unique = (items, key) =>
  [...new Set(items.map((a) => a[key]).filter(Boolean))].sort();
export function heading(title, extra = "") {
  return `<div class="p-head"><h2>${e(title)}</h2>${extra}</div>`;
}
function card(title, html, extra = "") {
  return `<section class="p-panel">${heading(title, extra)}${html}</section>`;
}
function stats(entries) {
  return `<div class="p-stats">${entries.map(([key, n, label, href]) => `<${href ? 'a href="' + href + '"' : "div"}><span>${e(key)}</span><strong>${typeof n === "number" ? number(n) : e(n)}</strong><small>${e(label)}</small></${href ? "a" : "div"}>`).join("")}</div>`;
}
function empty(msg) {
  return `<p class="p-empty">${e(msg)}</p>`;
}
function flag(a) {
  return `<span class="p-badge ${a.priority >= 2 ? "warn" : a.timing === "Historical" ? "muted" : ""}">${e(a.timing)}</span>`;
}
export function line(a, prefix = "") {
  return `<a class="p-row" data-report-id="${e(a.id)}" href="${detailLink(a)}"><span class="p-stack"><small>${e(prefix)}${e(a.cat)} · ${e(a.source)}</small><b>${e(a.title)}</b><span>${e(a.place)}</span></span><span class="p-stack p-end">${flag(a)}<small>${stamp(a.date)}</small></span></a>`;
}
const list = (items, msg = "No matching reports in the current snapshot.") =>
  items.length ? items.map((a) => line(a)).join("") : empty(msg);
function select(key, label, values, current) {
  return `<label>${label}<select name="${key}" aria-label="${label}">${values.map(([value, title]) => `<option value="${e(value)}" ${value === current ? "selected" : ""}>${e(title)}</option>`).join("")}</select></label>`;
}
function filters(items, params, config) {
  const query = params.get("q") || "";
  return `<form id="filters" class="p-filters"><label class="p-search">Search<input name="q" type="search" placeholder="Place, source or report" value="${e(query)}"></label>${config.map(([key, label, options]) => select(key, label, options || [["", "All"], ...unique(items, key).map((v) => [v, v])], params.get(key) || "")).join("")}<button type="submit">Apply</button><button type="reset">Reset</button></form>`;
}
function match(items, params) {
  const norm = (s) =>
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  const q = norm((params.get("q") || "").trim());
  return items.filter(
    (a) =>
      ["cat", "country", "timing", "district", "source"].every(
        (k) => !params.get(k) || a[k] === params.get(k),
      ) &&
      (!q ||
        norm(
          [a.title, a.place, a.note, a.status, a.source, a.country, a.id].join(
            " ",
          ),
        ).includes(q)),
  );
}
function page(items, params) {
  const pages = Math.max(1, Math.ceil(items.length / 20));
  const p = Math.min(pages, Math.max(1, parseInt(params.get("page"), 10) || 1));
  return `<div class="p-head"><b>${number(items.length)} reports</b><div class="p-pages"><button data-page="${p - 1}" ${p === 1 ? "disabled" : ""}>Previous</button> ${p} / ${pages} <button data-page="${p + 1}" ${p === pages ? "disabled" : ""}>Next</button></div></div>${list(items.slice((p - 1) * 20, p * 20))}`;
}
function bars(items, key, route) {
  const counts = new Map();
  for (const a of items) counts.set(a[key], (counts.get(a[key]) || 0) + 1);
  return (
    [...counts]
      .sort((a, b) => b[1] - a[1])
      .map(([label, n]) => {
        const text = `<span>${e(label)}</span><span class="p-track"><span style="width:${(100 * n) / items.length}%"></span></span><b>${number(n)}</b>`;
        return route
          ? `<a class="p-bar" href="#/${route}${route.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(label)}">${text}</a>`
          : `<div class="p-bar">${text}</div>`;
      })
      .join("") || empty("No records to group.")
  );
}
function mapBlock(items, scope, selected, facilities = []) {
  const pins = items.filter((a) => coordinates(a.xy));
  const count =
    number(pins.length) +
    " mapped · " +
    number(items.length - pins.length) +
    " without coordinates";
  return {
    pins,
    scope,
    selected,
    facilities,
    html: `<section class="p-panel p-geo">${heading(scope === "local" ? "Location" : scope === "pt" ? "Portugal" : "Report locations", '<button id="fit">Fit map</button>')}<div id="geo" aria-label="Report map"></div><small>${count}. Points can mark an area or station.${pins.some((a) => a.timing === "Historical") ? " Grey marks historical records." : ""} Select a point to inspect it.</small></section>`,
  };
}
function overview(d) {
  const high = d.watch.filter((a) => a.priority >= 2);
  const important = [...high, ...d.watch.filter((a) => a.priority < 2)];
  const top = [];
  const seen = new Set();
  for (const a of important) {
    if (!seen.has(a.cat)) {
      top.push(a);
      seen.add(a.cat);
    }
  }
  const map = mapBlock(d.watch, "eu");
  return {
    map,
    html:
      stats([
        [
          "Reports in scope",
          d.incidents.length,
          "Including scheduled notices",
          "#/incidents",
        ],
        [
          "Elevated reports",
          high.length,
          "Current source severity",
          "#/incidents?scope=elevated",
        ],
        [
          "Upcoming",
          d.incidents.filter((a) => a.timing === "Upcoming").length,
          "Future effective dates",
          "#/incidents?timing=Upcoming",
        ],
        [
          "Feeds responding",
          d.sources.length - d.failed.length + " / " + d.sources.length,
          "See source coverage",
          "#/reports-analytics",
        ],
      ]) +
      `<div class="p-split">${map.html}${card("Watch by hazard", '<p>Highest ranked current report in each category.</p><div class="p-scroll">' + list(top, "No current reports. Review forecasts or check source status.") + "</div>", '<a href="#/incidents">All reports →</a>')}</div>
 <div class="p-grid">${card(
   "Portugal",
   list(
     d.pt
       .filter((a) => a.kind === "Warning" && a.timing !== "Expired")
       .slice(0, 3)
       .concat(d.fires.filter((a) => d.pt.includes(a)).slice(0, 1)),
   ),
   '<a href="#/national-awareness">National view →</a>',
 )}${card("Incident mix", bars(d.incidents, "cat", "incidents"))}</div>`,
  };
}
function incidents(d, params) {
  const scope = params.get("scope");
  const pool =
    scope === "all"
      ? d.rows
      : scope === "elevated"
        ? d.watch.filter((a) => a.priority >= 2)
        : d.incidents;
  const items = match(pool, params);
  const map = mapBlock(items, "eu");
  return {
    map,
    html:
      filters(pool, params, [
        [
          "scope",
          "Scope",
          [
            ["", "Incidents & notices"],
            ["elevated", "Elevated reports"],
            ["all", "All records & archives"],
          ],
        ],
        ["cat", "Hazard"],
        ["country", "Country"],
        ["timing", "Status"],
        ...(scope === "all" ? [["source", "Source"]] : []),
      ]) +
      `<div class="p-split p-register"><section class="p-panel">${page(items, params)}</section>${map.html}</div>`,
  };
}
function fact(label, value) {
  return `<div><dt>${e(label)}</dt><dd>${e(value ?? "Not supplied")}</dd></div>`;
}
function resources(a) {
  const r = a.resources,
    w = a.weather;
  return (
    (r
      ? card(
          "Reported response",
          `<dl>${fact("Personnel", r.personnel)}${fact("Vehicles", r.vehicles)}${fact("Aircraft", r.aircraft)}</dl><p>Counts in the source report. They do not establish current deployment or availability.</p>`,
        )
      : "") +
    (w
      ? card(
          "Station observation",
          `<p>${e(w.station)} · ${stamp(w.date)}</p><dl>${fact("Temperature", w.temperature == null ? null : w.temperature + " °C")}${fact("Humidity", w.humidity == null ? null : w.humidity + "%")}${fact("Wind", w.windKmh == null ? null : w.windKmh + " km/h " + (w.direction || ""))}</dl>`,
        )
      : "")
  );
}
function evidence(a) {
  return `<section class="p-panel" data-report-id="${e(a.id)}">${heading(a.cat + " · " + a.kind, flag(a))}<h3>${e(a.title)}</h3><p>${e(a.place)}</p><p>${e(a.note)}</p><dl>${fact("Source", a.source)}${fact("Source status", a.status)}${fact("Source time", stamp(a.date))}${a.onset ? fact("Effective", stamp(a.onset)) : ""}${a.until ? fact("Ends", stamp(a.until)) : ""}${a.updated ? fact("Updated", stamp(a.updated)) : ""}${a.incidentId ? fact("Source ID", a.incidentId) : ""}${fact("Reported point", a.xy ? a.xy[1].toFixed(4) + ", " + a.xy[0].toFixed(4) : "No coordinates")}</dl><div class="p-links">${external(a.link, "Original source")}<a href="#/response-access?report=${encodeURIComponent(a.id)}">Response & access →</a></div></section>`;
}
function detail(d, a) {
  const nearby = related(a, d.rows, 50).slice(0, 8);
  const map = a.xy ? mapBlock([a, ...nearby], "local", a) : null;
  const other = d.rows
    .filter((b) => a.source === b.source && b.id !== a.id)
    .slice(0, 5);
  const context = nearby.length
    ? nearby
        .map((b) => line(b, distance(a.xy, b.xy).toFixed(1) + " km · "))
        .join("")
    : empty("No other mapped reports within 50 km.");
  return {
    map,
    html: `<div class="p-links"><a href="#/incidents">← Incidents</a><a href="#/europe">Crisis Monitor</a></div><div class="p-grid">${evidence(a)}${map?.html || card("Location", empty("This report has no map point. " + a.place))}${resources(a)}${a.xy ? card("Nearby reports", "<p>Distance does not imply a connection.</p>" + context) : ""}${card("More from " + a.source, list(other))}</div>`,
  };
}
function fire(d, p) {
  const items = match(d.fires, p);
  const archive = d.fires.filter((a) => a.timing === "Historical").length;
  const live = d.sources.find((s) => s.name === "Fogos.pt")?.ok && !d.stale;
  const selected = items.find((a) => a.id === p.get("report")) || items[0];
  const map = mapBlock(items, "pt", selected);
  return {
    map,
    html:
      stats([
        [
          "Reported active",
          live ? d.activeFires.length : "Unknown",
          "Latest Fogos.pt listing",
        ],
        [
          "Closing",
          live
            ? d.fires.filter((a) => a.timing === "Closing").length
            : "Unknown",
          "Conclusion phase",
        ],
        ["History", archive, "Recent search results"],
        [
          "Districts",
          unique(d.fires, "district").length,
          "Across listed reports",
        ],
      ]) +
      filters(d.fires, p, [
        ["district", "District"],
        ["timing", "Status"],
      ]) +
      `<div class="p-split">${map.html}<section class="p-panel">${heading("Fire reports", number(items.length))}<div class="p-scroll">${list(items, "No matching fire reports. Check filters and feed status.")}</div></section></div>` +
      (selected
        ? `<div class="p-grid">${card("Latest matching report", line(selected) + "<p>" + e(selected.note) + "</p>")}${resources(selected)}</div>`
        : ""),
  };
}
function access(d, a, p, reference) {
  const base = a.xy;
  const all = reference.facilities || [];
  const local = base ? related(a, all, 100) : [];
  const sites = local
    .filter((f) => !p.get("facility") || f.kind === p.get("facility"))
    .slice(0, 12);
  const notices = d.incidents.filter((b) =>
    ["Roads", "Transit"].includes(b.cat),
  );
  const nearby = related(a, notices, 75);
  const regional = notices.filter((b) => b.country && b.country === a.country);
  const available = nearby.length
    ? nearby
    : regional.length
      ? regional
      : notices;
  const scope = nearby.length
    ? "Within 75 km"
    : regional.length
      ? "Same country · " + a.country
      : "Across monitored networks";
  const map = base
    ? mapBlock([a, ...nearby], "local", a, sites)
    : mapBlock(available, "eu");
  const change = select(
    "facility",
    "Facility type",
    [
      ["", "All facilities"],
      ["hospital", "Hospitals"],
      ["fire_station", "Fire stations"],
      ["health_centre", "Health centres"],
    ],
    p.get("facility"),
  );
  const facilityList = reference.error
    ? empty("Facility directory unavailable. Reload to retry.")
    : sites.length
      ? sites
          .map(
            (f) =>
              `<div class="p-row"><span class="p-stack">${external(f.link, f.name)}<small>${e(f.kind.replace("_", " "))}</small></span><b>${distance(base, f.xy).toFixed(1)} km</b></div>`,
          )
          .join("")
      : empty(
          !base
            ? "The selected report has no map point. Distances cannot be calculated."
            : "No matching reference facilities within 100 km. The directory covers Portugal only.",
        );
  return {
    map,
    html: `<div class="p-links"><a href="#/incidents">Choose another report →</a><a href="#/fire-activity">Fire records</a></div>${card("Selected report", line(a))}<div class="p-split">${map.html}${card("Nearby facilities", '<p>Portugal · straight-line distance, no travel times or availability.</p><form id="facility">' + change + '</form><div class="p-scroll">' + facilityList + "</div>")}</div>
 <div class="p-grid">${resources(a)}${card("Transport disruptions", "<p>" + e(scope) + '. Check with operators before travel. No route clearance is inferred.</p><div class="p-scroll">' + list(available.slice(0, 25)) + "</div>", '<a href="#/incidents?cat=Roads">Road notices →</a>')}${card("Reference directory", reference.error ? empty("Directory unavailable") : "<p>" + number(all.length) + " mapped sites. Locations are approximate.</p>" + (reference.sources || []).map((s) => "<p>" + external(s.url, s.name) + " · " + e(s.asOf) + "</p>").join("") + "<p>" + external("https://www.openstreetmap.org/copyright", "© OpenStreetMap contributors · ODbL") + ' · Município de Lisboa · CC0</p><a download href="/assets/europe/access.json">Download directory ↓</a>')}</div>`,
  };
}
function national(d, p) {
  const pt = d.pt,
    items = match(pt, p);
  const map = mapBlock(items, "pt");
  return {
    map,
    html:
      stats([
        ["Portugal", pt.length, "Reports and archives"],
        [
          "IPMA warnings",
          pt.filter((a) => a.source === "IPMA" && a.timing !== "Expired")
            .length,
          "Current and upcoming",
        ],
        [
          "Fire reports",
          pt.filter((a) => a.cat === "Fire").length,
          "Includes historical reports",
        ],
        ["Sources", unique(pt, "source").length, "With Portugal records"],
      ]) +
      filters(pt, p, [
        ["cat", "Category"],
        ["source", "Source"],
      ]) +
      `<div class="p-split">${map.html}${card("Portugal · reports", '<div class="p-scroll">' + list(items) + "</div>", number(items.length))}</div><div class="p-grid">${card("District warnings", list(pt.filter((a) => a.source === "IPMA").slice(0, 5)), '<a href="#/national-awareness?source=IPMA">All warnings →</a>')}${card("National report mix", bars(pt, "cat", "national-awareness"))}</div>`,
  };
}
function analytics(d) {
  const covered = d.rows.filter((a) => a.xy).length;
  return {
    html:
      stats([
        ["Source records", d.rows.length, "Can overlap"],
        ["Geolocated", covered, "Including representative points"],
        ["List only", d.rows.length - covered, "No supplied point"],
        ["Unavailable", d.failed.length, "Failed feed checks"],
      ]) +
      `<div class="p-grid">${card("Reports by category", bars(d.rows, "cat", "incidents?scope=all"))}${card("Evidence types", bars(d.rows, "kind"))}</div>${card("Source coverage", d.sources.map((s) => `<div class="p-row"><span class="p-stack">${external(s.url, s.name)}<small>Checked ${stamp(s.checked)}</small></span><span>${s.ok ? (s.items.length ? '<a href="#/incidents?scope=all&source=' + encodeURIComponent(s.name) + '">' + number(s.items.length) + " records →</a>" : "0 records") : "Unavailable"}</span></div>`).join(""), '<button id="download">Export CSV ↓</button>')}`,
  };
}
export function present(route, d, p, selected, reference) {
  if (route === "command-overview") return overview(d);
  if (route === "incidents") return incidents(d, p);
  if (route === "fire-activity") return fire(d, p);
  if (route === "national-awareness") return national(d, p);
  if (route === "reports-analytics") return analytics(d);
  if (!selected)
    return {
      html: card(
        "Report unavailable",
        empty("The selected report is no longer in this feed snapshot.") +
          '<a href="#/incidents">Choose a current report →</a>',
      ),
    };
  return route === "response-access"
    ? access(d, selected, p, reference)
    : detail(d, selected);
}
