import test from "node:test";
import assert from "node:assert/strict";
import {
  project,
  resolveSelection,
  distance,
  related,
} from "../src/approved/data/public.js";

const row = {
  source: "Fogos.pt",
  cat: "Fire",
  kind: "Report",
  country: "Portugal",
  phase: "closing",
  place: "Porto",
  xy: [-8.6, 41.1],
  date: "2026-01-02T00:00:00Z",
  id: "pt-1",
};
const items = [
  row,
  {
    ...row,
    source: "EMSC",
    country: "Italy",
    place: "Rome",
    xy: [12.5, 41.9],
    kind: "Observation",
    cat: "Seismic",
    id: "quake",
  },
  { ...row, kind: "Archive", phase: "closed", id: "old" },
  {
    ...row,
    source: "IPMA",
    kind: "Warning",
    cat: "Weather",
    id: "future",
    date: "2026-01-06T00:00:00Z",
  },
  {
    ...row,
    source: "WHO",
    country: "",
    place: "Global",
    kind: "Bulletin",
    cat: "Health",
    xy: null,
    id: "global",
  },
  {
    ...row,
    source: "IPMA",
    cat: "Weather",
    kind: "Warning",
    until: "2026-01-02T12:00:00Z",
    id: "expired",
  },
];
const snapshot = {
  time: "2026-01-03T00:00:00Z",
  sources: [
    { ok: true, items },
    { ok: false, items: [] },
  ],
};
test("shared reports distinguish forecasts, closing fires and historical data", () => {
  const d = project(snapshot, Date.parse(snapshot.time));
  assert.equal(d.rows.length, 6);
  assert.equal(d.pt.length, 4);
  assert.equal(d.fires.length, 2);
  assert.equal(d.activeFires.length, 0);
  assert.equal(d.failed.length, 1);
  assert.deepEqual(d.incidents.map((r) => r.id).sort(), [
    "future",
    "pt-1",
    "quake",
  ]);
  assert.equal(d.rows.find((r) => r.id === "future").timing, "Upcoming");
});
test("unknown links never silently open another event", () => {
  const d = project(snapshot, Date.parse(snapshot.time));
  assert.equal(resolveSelection(d, "missing", "quake"), null);
  assert.equal(resolveSelection(d, "pt-1", "quake").id, "pt-1");
  assert.equal(resolveSelection(d, null, "quake").id, "quake");
});
test("proximity requires coordinates and cannot match an unrelated distant event", () => {
  assert.ok(distance([0, 0], [0, 1]) > 111);
  assert.equal(distance(null, row.xy), Infinity);
  assert.deepEqual(
    related(row, items, 30)
      .map((a) => a.id)
      .sort(),
    ["expired", "future", "old"],
  );
});
import { validSnapshot } from "../src/approved/data/public.js";
test("upgrade waits for stable identifiers from the new collector", () => {
  assert.ok(validSnapshot(snapshot));
  assert.equal(
    validSnapshot({
      ...snapshot,
      sources: [{ ok: true, items: [{ ...row, id: undefined }] }],
    }),
    false,
  );
});
test("stale active reports lose current status", () => {
  const cached = project(
    {
      ...snapshot,
      sources: [{ ok: true, items: [{ ...row, phase: "active" }] }],
    },
    Date.parse(snapshot.time) + 21 * 60000,
  );
  assert.equal(cached.activeFires.length, 0);
  assert.equal(cached.rows[0].timing, "Last reported active");
});
