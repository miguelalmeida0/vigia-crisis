import { mountCyber } from "./routes/cyber.js";
import L from "leaflet";
import { shell } from "./ui/shell.js";
import { e } from "./ui/html.js";
import { project, resolveSelection, validSnapshot } from "./data/public.js";
import {
  routes,
  present,
  stamp,
  detailLink,
  external,
} from "./routes/public.js";

const selectedKey = "vigia.selected.public";
const colors = {
  Fire: "#cc322e",
  Weather: "#1662ae",
  Seismic: "#ae6611",
  Roads: "#984db2",
  Transit: "#994901",
  Flood: "#0656ad",
  Civil: "#b12e75",
};
let landPromise;
function showMap(node, model) {
  const map = L.map(node, {
    scrollWheelZoom: false,
    preferCanvas: true,
    zoomAnimation: false,
    fadeAnimation: false,
    markerZoomAnimation: false,
    minZoom: 2,
    maxZoom: 17,
    attributionControl: true,
  });
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution("Natural Earth");
  const pos = (a) => [a.xy[1], a.xy[0]];
  const focus = () => {
    if (model.scope === "local")
      map.setView(pos(model.selected), model.facilities.length ? 10 : 7);
    else if (model.scope === "pt")
      map.fitBounds(
        [
          [36.8, -9.6],
          [42.3, -6],
        ],
        { padding: [10, 10] },
      );
    else
      map.fitBounds(
        [
          [34, -13],
          [62, 38],
        ],
        { padding: [2, 2] },
      );
  };
  focus();
  const points = [];
  const fit = document.getElementById("fit");
  fit.onclick = () =>
    points.length
      ? map.fitBounds(points, { padding: [22, 22], maxZoom: 9, animate: false })
      : focus();
  const mapLayer = L.layerGroup().addTo(map);
  const street = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 17,
    attribution:
      '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  });
  L.control
    .layers({ "Regional map": mapLayer, "Street map": street }, null, {
      position: "topright",
    })
    .addTo(map);
  street.once("tileerror", () => {
    map.removeLayer(street);
    mapLayer.addTo(map);
    node.nextElementSibling.prepend("Street imagery unavailable. ");
  });
  let disposed = false;
  landPromise ??= fetch("/assets/europe/land.json").then((r) => r.json());
  landPromise
    .then((rings) => {
      if (disposed) return;
      const shape = L.polygon(
        rings.map((r) => [r.map(([x, y]) => [y, x])]),
        {
          color: "#98adc2",
          weight: 1,
          fillColor: "#f6f7f1",
          fillOpacity: 1,
          interactive: false,
        },
      );
      shape.on("add", () => shape.bringToBack()).addTo(mapLayer);
      for (const [label, y, x] of [
        ["PORTUGAL", 39.5, -8.1],
        ["SPAIN", 40, -3],
        ["FRANCE", 46, 2],
        ["ITALY", 43, 12],
        ["GERMANY", 51, 10],
        ["UK", 54, -3],
        ["SWEDEN", 62, 16],
        ["POLAND", 52, 19],
        ["GREECE", 39, 22],
        ["TÜRKIYE", 39, 34],
        ["UKRAINE", 49, 31],
        ["ROMANIA", 46, 25],
        ["NORWAY", 61, 8],
      ]) {
        L.marker([y, x], {
          interactive: false,
          keyboard: false,
          icon: L.divIcon({
            className: "p-country",
            iconSize: [78, 14],
            html: label,
          }),
        }).addTo(mapLayer);
      }
    })
    .catch(() => {
      if (!disposed)
        node.nextElementSibling.prepend("Boundary data unavailable. ");
    });
  for (const a of [
    ...model.pins.filter((x) => x !== model.selected),
    ...model.facilities,
    ...(model.selected?.xy ? [model.selected] : []),
  ]) {
    const center = pos(a);
    points.push(center);
    const isSite = !!a.name,
      chosen = a === model.selected;
    const color = isSite
      ? "#007256"
      : a.timing === "Historical"
        ? "#697a93"
        : colors[a.cat] || "#344e78";
    const pin = L.circleMarker(center, {
      radius: chosen ? 10 : isSite ? 6 : 5,
      color: chosen ? "#14233e" : "white",
      fillColor: color,
      weight: chosen ? 3 : 1.2,
      fillOpacity: 0.9,
    });
    const detail = isSite
      ? external(a.link, a.name)
      : `<a href="${detailLink(a)}">${e(a.title)} →</a><br>${e(a.place)}<br>${e(a.timing)} · ${e(a.source)}`;
    pin.addTo(map).bindPopup(detail);
  }
  if (
    (model.scope === "local" && points.length > 1) ||
    (model.scope === "pt" &&
      model.pins.length &&
      model.pins.every((a) => a.xy[0] < -10))
  )
    fit.onclick();
  if (model.scope === "local" && model.selected)
    L.marker(pos(model.selected), {
      interactive: false,
      keyboard: false,
      icon: L.divIcon({
        className: "p-marker",
        html: e(model.selected.cat),
        iconSize: [92, 22],
        iconAnchor: [46, 38],
      }),
    }).addTo(map);
  const resize = new ResizeObserver(() => {
    if (!disposed) map.invalidateSize({ animate: false });
  });
  resize.observe(node);
  return () => {
    disposed = true;
    resize.disconnect();
    map.remove();
  };
}

function exportRows(items) {
  const keys = [
    "id",
    "cat",
    "kind",
    "title",
    "place",
    "status",
    "timing",
    "source",
    "date",
    "until",
    "link",
  ];
  const quote = (v) =>
    '"' +
    String(v ?? "")
      .replace(/^([\s]*[=@+\-])/, "'$1")
      .replaceAll('"', '""') +
    '"';
  const url = URL.createObjectURL(
    new Blob(
      [
        [
          keys.join(","),
          ...items.map((r) => keys.map((k) => quote(r[k])).join(",")),
        ].join("\r\n"),
      ],
      { type: "text/csv" },
    ),
  );
  const a = document.createElement("a");
  a.download = "vigia-reports.csv";
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function startPublic(app) {
  let raw,
    data,
    dispose,
    previous,
    failed = false,
    loading = false;
  let directory = { facilities: [], sources: [] };
  try {
    previous = sessionStorage.getItem(selectedKey);
  } catch {}
  const directoryLoad = fetch("/assets/europe/access.json")
    .then((r) => r.json())
    .then((d) => (directory = d))
    .catch(() => {
      directory.error = true;
    });
  function draw() {
    dispose?.();
    dispose = null;
    document.body.classList.remove("nav-open");
    const [path, query] = location.hash.slice(2).split("?");
    const aliases = {
      intelligence: "fire-activity",
      operations: "response-access",
      "global-awareness": "national-awareness",
    };
    const route =
      routes.find(([key]) => key === (aliases[path] || path))?.[0] ||
      "command-overview";
    const params = new URLSearchParams(query);
    const state = {
      runtime: {
        runtime: {
          session: {
            actor: {
              name: "Public feeds",
              role: "Read only",
              region: "Europe",
            },
            authenticated: true,
          },
        },
      },
      publicRoutes: routes,
    };
    const a = data && resolveSelection(data, params.get("report"), previous);
    if (a && ["incident-detail", "response-access"].includes(route)) {
      previous = a.id;
      try {
        sessionStorage.setItem(selectedKey, a.id);
      } catch {}
      if (!params.has("report")) {
        params.set("report", a.id);
        history.replaceState(null, "", "#/" + route + "?" + params);
      }
    }
    document.body.dataset.vigiaRoute = route;
    document.title = routes.find(([key]) => key === route)[1] + " · VIGIA";
    let view, content;
    if (route === "cyber") content = '<section class="cy" data-public-route="cyber"></section>';
    else if (!data)
      content = `<section class="p-panel" role="status"><h2>Collecting public reports</h2><p>${failed ? "No snapshot available yet. Checking again in five seconds. Verify the feed worker if this persists." : "Contacting the sources. The first collection can take a minute."}</p><button id="retry">Check again</button></section>`;
    else {
      const alert =
        failed || data.stale
          ? "Last saved snapshot · check source times"
          : data.failed.length
            ? data.failed.length + " feeds unavailable"
            : "";
      const status = `<div class="p-status"><span>Checked ${stamp(data.time)} · ${data.sources.length - data.failed.length}/${data.sources.length} feeds</span><strong role="status">${e(alert)}</strong><a href="#/reports-analytics">Coverage →</a></div>`;
      if (route === "europe")
        content = (failed ? status : "") + "<vigia-europe></vigia-europe>";
      else {
        view = present(route, data, params, a, directory);
        content =
          status +
          `<div class="p-body" data-public-route="${route}">${view.html}</div>`;
      }
    }
    const template = document.createElement("template");
    template.innerHTML = shell(route, state, content);
    const monitor = template.content.querySelector("vigia-europe");
    if (monitor) monitor.publicSnapshot = raw;
    app.replaceChildren(template.content);
    if (route === "cyber") dispose = mountCyber(app.querySelector(".cy"));
    if (view?.map) dispose = showMap(document.getElementById("geo"), view.map);
    const form = document.getElementById("filters");
    function go(p) {
      location.hash = "#/" + route + (p.size ? "?" + p : "");
    }
    if (form) {
      form.onsubmit = (event) => {
        event.preventDefault();
        go(new URLSearchParams([...new FormData(form)].filter(([, v]) => v)));
      };
      form.onreset = () => go(new URLSearchParams());
      form.onchange = (event) => {
        if (event.target.tagName === "SELECT") form.requestSubmit();
      };
    }
    const facility = document.getElementById("facility");
    if (facility)
      facility.onchange = () => {
        params.set("facility", facility.elements.facility.value);
        go(params);
      };
    for (const b of app.querySelectorAll("[data-page]"))
      b.onclick = () => {
        params.set("page", b.dataset.page);
        go(params);
      };
    const download = document.getElementById("download");
    if (download) download.onclick = () => exportRows(data.rows);
    const retry = document.getElementById("retry");
    if (retry) retry.onclick = load;
    const sidebar = document.getElementById("primary-navigation");
    const opener = app.querySelector(".mobile-menu");
    const skip = app.querySelector(".skip-link");
    skip.onclick = (event) => {
      event.preventDefault();
      document.getElementById("main-content").focus();
    };
    const mobile = matchMedia("(max-width:760px)");
    const resizeMenu = () => menu(false);
    mobile.addEventListener("change", resizeMenu);
    const disposeMap = dispose;
    dispose = () => {
      disposeMap?.();
      mobile.removeEventListener("change", resizeMenu);
    };
    function menu(open) {
      const closing = document.body.classList.contains("nav-open");
      sidebar.inert = mobile.matches && !open;
      app.querySelector(".vg-main").inert = open;
      skip.inert = open;
      document.body.classList.toggle("nav-open", open);
      sidebar.classList.toggle("menu-open", open);
      app.querySelector(".mobile-shade").classList.toggle("open", open);
      app
        .querySelector(".mobile-menu")
        .setAttribute("aria-expanded", String(open));
      if (open) sidebar.querySelector(".active")?.focus();
      else if (closing && mobile.matches) opener.focus();
    }
    menu(false);
    opener.onclick = () => menu(true);
    for (const closer of app.querySelectorAll(
      '[data-action="nav-close"],.nav-link,.brand',
    ))
      closer.addEventListener("click", () => menu(false));
    const main = document.getElementById("main-content");
    main.scrollTop = 0;
  }
  async function load() {
    if (loading) return;
    loading = true;
    let snapshot;
    try {
      const r = await fetch("/backend/api/europe/reports", {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw Error("Feed temporarily unavailable");
      snapshot = await r.json();
      if (!validSnapshot(snapshot)) throw Error("Invalid snapshot");
    } catch {
      loading = false;
      if (
        !failed ||
        (raw && !data.stale && Date.now() - Date.parse(raw.time) > 1200000)
      ) {
        failed = true;
        if (raw) data = project(raw);
        if (!app.querySelector(".cy")) draw();
      }
      return;
    }
    await directoryLoad;
    loading = false;
    const changed =
      failed ||
      snapshot.time !== raw?.time ||
      data?.stale !== Date.now() - Date.parse(snapshot.time) > 1200000;
    if (!changed) return;
    raw = snapshot;
    data = project(raw);
    failed = false;
    const monitor = app.querySelector("vigia-europe");
    if (monitor && !app.querySelector(".p-status")) {
      monitor.publicSnapshot = raw;
      monitor.dispatchEvent(new Event("snapshot"));
    } else if (!app.querySelector(".cy")) draw();
  }
  window.addEventListener("hashchange", () => {
    draw();
    window.scrollTo(0, 0);
    document.getElementById("main-content").focus({ preventScroll: true });
  });
  window.addEventListener("keydown", (event) => {
    if (
      event.key === "Escape" &&
      document.body.classList.contains("nav-open")
    ) {
      app.querySelector(".mobile-close").click();
      app.querySelector(".mobile-menu").focus();
    }
  });
  if (!location.hash) history.replaceState(null, "", "#/command-overview");
  draw();
  load();
  setInterval(() => {
    if (!data || failed || Date.now() - Date.parse(data.time) >= 900000) load();
  }, 5000);
}
