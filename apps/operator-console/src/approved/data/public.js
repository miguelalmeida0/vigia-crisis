// Feed reports retain their original scope. A bulletin, an observed quake and a
// forecast are different evidence, even where their map positions coincide.
export const coordinates = (xy) =>
  Array.isArray(xy) &&
  xy.length === 2 &&
  xy.every(Number.isFinite) &&
  Math.abs(xy[0]) <= 180 &&
  Math.abs(xy[1]) <= 90;
export function distance(a, b) {
  if (!coordinates(a) || !coordinates(b)) return Infinity;
  const radians = Math.PI / 180;
  const sin2 = (d) => Math.sin((d * radians) / 2) ** 2;
  return (
    12742 *
    Math.asin(
      Math.sqrt(
        Math.min(
          1,
          sin2(a[1] - b[1]) +
            Math.cos(a[1] * radians) *
              Math.cos(b[1] * radians) *
              sin2(a[0] - b[0]),
        ),
      ),
    )
  );
}
export function related(row, items, radius = 50) {
  return items
    .filter((a) => a.id !== row.id && distance(a.xy, row.xy) <= radius)
    .sort((a, b) => distance(a.xy, row.xy) - distance(b.xy, row.xy));
}
export function timeOf(s) {
  if (!s) return NaN;
  // Never apply the browser's local zone to a provider's unzoned value.
  return Date.parse(
    /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(s) ? s + "Z" : s,
  );
}
export function timing(a, now) {
  if (
    a.kind === "Archive" ||
    a.phase === "closed" ||
    a.phase === "archived" ||
    a.status === "Closed"
  )
    return "Historical";
  if (timeOf(a.until) <= now) return "Expired";
  if (
    a.cat === "Fire" &&
    (a.phase === "closing" ||
      ["conclusão", "em conclusão"].includes(a.status?.toLowerCase()))
  )
    return "Closing";
  if (timeOf(a.onset || a.date) > now) return "Upcoming";
  if (a.phase === "active") return "Reported active";
  if (a.kind === "Warning") return "Warning";
  return a.kind;
}
export function validSnapshot(s) {
  return (
    Number.isFinite(timeOf(s?.time)) &&
    Array.isArray(s.sources) &&
    s.sources.every(
      (feed) =>
        !feed.ok ||
        (Array.isArray(feed.items) &&
          feed.items.every((a) => a.id && typeof a.source === "string")),
    )
  );
}
export function project(snapshot, now = Date.now()) {
  const { sources, time } = snapshot;
  const rows = sources
    .flatMap((s) => (s.ok ? s.items : []))
    .map((a) => ({
      ...a,
      id: String(a.id),
      xy: coordinates(a.xy) ? a.xy : null,
      timing: timing(a, now),
    }));
  const pt = rows.filter(
    (a) =>
      a.country === "Portugal" ||
      a.source === "IPMA" ||
      a.source.startsWith("Fogos.pt") ||
      /\bPortugal\b/i.test(a.place),
  );
  const fires = rows
    .filter((a) => a.cat === "Fire")
    .sort((a, b) => (timeOf(b.date) || 0) - (timeOf(a.date) || 0));
  const stale =
    !Number.isFinite(timeOf(time)) || now - timeOf(time) > 20 * 60000;
  if (stale)
    for (const a of fires)
      if (a.timing === "Reported active") a.timing = "Last reported active";
  const activeFires = stale
    ? []
    : fires.filter((a) => a.timing === "Reported active");
  const incidents = rows.filter(
    (a) =>
      !["Historical", "Expired"].includes(a.timing) &&
      (["Report", "Warning", "Notice"].includes(a.kind) ||
        a.source === "EMSC" ||
        a.source === "GDACS"),
  );
  const order = (a, b) =>
    (b.priority || 0) - (a.priority || 0) ||
    (timeOf(b.date) || 0) - (timeOf(a.date) || 0);
  incidents.sort(order);
  const watch = incidents.filter(
    (r) => r.timing !== "Closing" && r.timing !== "Upcoming",
  );
  return {
    time,
    stale,
    rows,
    pt,
    fires,
    activeFires,
    incidents,
    watch,
    sources,
    failed: sources.filter((s) => !s.ok),
    byId: new Map(rows.map((a) => [a.id, a])),
  };
}
export function resolveSelection(d, explicit, previous) {
  if (explicit) return d.byId.get(explicit) ?? null;
  return (
    d.byId.get(previous) ??
    d.activeFires[0] ??
    d.watch.find((a) => a.xy && a.country === "Portugal") ??
    d.fires.find((a) => a.xy && a.timing === "Closing") ??
    d.pt.find(
      (a) => a.xy && a.country === "Portugal" && a.timing === "Upcoming",
    ) ??
    d.watch.find((a) => a.xy) ??
    d.incidents[0] ??
    d.fires[0] ??
    d.rows[0] ??
    null
  );
}
