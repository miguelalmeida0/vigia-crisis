export const providers = {
  CISA: [
    "CISA KEV",
    "Catalog of vulnerabilities with evidence of exploitation. Dates indicate addition to the catalog.",
  ],
  Baseline: [
    "CISA archive",
    "Last published snapshot at or before the 30-day cutoff. Changes are bounded by the two releases.",
  ],
  FIRST: [
    "FIRST EPSS",
    "Probability of observed exploitation in the next 30 days. Scores by Empirical Security.",
  ],
  Microsoft: [
    "Microsoft MSRC",
    "Latest monthly product and remediation document. Coverage varies by product and release.",
  ],
  WA: [
    "Washington Attorney General",
    "Cyberattack notifications affecting Washington residents. Submission dates and regional counts.",
  ],
  HIBP: [
    "Have I Been Pwned",
    "Verified domain breaches. Sensitive, retired, spam, fabricated, malware and stealer records excluded.",
  ],
  SEC: [
    "SEC EDGAR",
    "Recent Form 8-K Item 1.05 filings and amendments for monitored issuers only.",
  ],
  "CERT-EU": [
    "CERT-EU",
    "Latest security advisories. Applicability requires product verification.",
  ],
  "EU brief": [
    "CERT-EU briefs",
    "European sections of public monthly assessments. Topics may overlap.",
  ],
  "Earlier EPSS": [
    "FIRST archive",
    "Daily EPSS snapshot from approximately a week ago.",
  ],
  ISC: [
    "SANS Internet Storm Center",
    "Aggregate packet and IP address counts reported to the network. The current day is partial.",
  ],
  Radar: [
    "Cloudflare Radar",
    "Global layer 7 activity on Cloudflare’s network. Coverage excludes other providers.",
  ],
};
export const views = [
  "Overview",
  "Incidents",
  "Exploitation",
  "Ransomware",
  "Portugal & Europe",
  "Changes",
  "Activity",
  "Watchlist",
  "Cases",
  "Sources",
];
export const clocks = {
  CISA: "Added to KEV",
  HIBP: "Added to HIBP",
  WA: "Submitted",
  SEC: "Last filing",
  "CERT-EU": "Published",
  "EU brief": "Brief published",
};
export const isIncident = (r) => ["WA", "SEC", "HIBP"].includes(r.source);
export const isPT = (r) =>
  r.portugal || r.domain?.toLowerCase().endsWith(".pt");
export const isEU = (r) =>
  isPT(r) ||
  ["EU brief", "CERT-EU"].includes(r.source) ||
  /\.(eu|es|fr|de|it|be|pl|nl|at|bg|hr|cy|cz|dk|ee|fi|gr|hu|ie|lv|lt|lu|mt|ro|sk|si|se)$/i.test(
    r.domain || "",
  );
export const isRansom = (r) =>
  r.ransomware === "Known" || r.label === "Ransomware";
export const difference = (r) =>
  r.baseline?.length ||
  r.history.length ||
  Math.abs(r.score != null && r.previous != null ? r.score - r.previous : 0) >=
    0.1;
export const iso = (t) => new Date(t).toISOString().slice(0, 10);
export const since = (r, n, now = Date.now()) =>
  r.date >= iso(now - 86400000 * (n - 1)) && r.date <= iso(now);
export function status(f, now = Date.now()) {
  if (f.disabled) return "Not connected";
  if (!f.received) return f.error ? "Unavailable" : "Collecting";
  if (f.error) return "Last saved";
  return now - Date.parse(f.received) > f.interval * 90000 + 120000
    ? "Stale"
    : "Checked";
}
export const textKey = (s) => s?.normalize("NFKC").trim().toLowerCase();
export function matches(r, watch) {
  return watch.filter((x) =>
    x.type === "Record"
      ? x.value === r.id
      : x.type === "Domain"
        ? textKey(r.domain) === textKey(x.value)
        : x.type === "Organization"
          ? isIncident(r) && textKey(r.title) === textKey(x.value)
          : x.type === "Vendor"
            ? textKey(r.vendor) === textKey(x.value)
            : [r.product, ...(r.ms?.products || [])].some(
                (p) => textKey(p) === textKey(x.value),
              ),
  );
}
export function select(rows, view, state) {
  const selected =
    {
      Incidents: isIncident,
      Exploitation: (r) => r.source === "CISA",
      Ransomware: isRansom,
      "Portugal & Europe": isEU,
      Changes: difference,
      Watchlist: (r) => r.matches.length,
      Cases: (r) => state.cases[r.id],
      Overview: (r) => r.kind !== "Assessment" || isPT(r),
    }[view] || (() => true);
  return rows
    .filter(
      (r) =>
        selected(r) &&
        (!state.source || r.source === state.source) &&
        (!state.revised || r.baseline?.length) &&
        (!state.rising ||
          (r.score != null &&
            r.previous != null &&
            r.score - r.previous >= 0.1)) &&
        (!state.newUse ||
          r.baseline?.some(
            (c) => c.field === "Ransomware use" && c.after === "Known",
          )) &&
        (!state.sector || r.sector === state.sector) &&
        (!state.pt || isPT(r)) &&
        (!state.days || since(r, state.days)) &&
        (!state.date || r.date === state.date) &&
        (!state.q || r.search.includes(textKey(state.q))),
    )
    .sort((a, b) => {
      if (state.sort === "EPSS") return (b.score ?? -1) - (a.score ?? -1);
      if (state.sort === "Event date")
        return (b.occurred || "").localeCompare(a.occurred || "");
      if (
        state.sort === "Watched first" &&
        !!a.matches.length !== !!b.matches.length
      )
        return b.matches.length ? 1 : -1;
      if (view === "Changes" && state.sort === "Latest")
        return (
          (b.history.at(-1)?.at || "").localeCompare(
            a.history.at(-1)?.at || "",
          ) || Number(isRansom(b)) - Number(isRansom(a))
        );
      return b.date.localeCompare(a.date) || a.title.localeCompare(b.title);
    });
}
