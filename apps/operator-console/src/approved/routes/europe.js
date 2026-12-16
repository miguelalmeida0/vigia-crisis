// Independent source observations stay separate from the canonical incident projection.
class EuropeMonitor extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `<link rel="stylesheet" href="./assets/europe/europe.css"><header><div id="clock" role="status">Connecting to public feeds…</div><button id="cases">Cases</button><button id="sources">Sources</button><button id="export">Export CSV ↓</button></header>
<div><nav id="cats" aria-label="Hazards"></nav><select id="category" aria-label="Filter by category"></select>
<section><div class="map"><canvas id="canvas" aria-label="Map of records with coordinates. All records available in the list."></canvas><div class="controls"><button id="plus" aria-label="Zoom in">+</button><button id="minus" aria-label="Zoom out">−</button><button id="reset">Fit</button></div><div id="tip" hidden></div><div id="mapped"></div><div class="credit">Natural Earth · © EuroGeographics for the administrative boundaries</div></div>
<aside><div class="tools"><div class="flex"><strong id="count">Records</strong><select id="sort" aria-label="Sort reports"><option>Priority first</option><option>Newest first</option></select></div>
<div class="flex"><input type="search" placeholder="Search place, hazard, source" aria-label="Search records" id="search"><select id="kind" aria-label="Record type"><option value="">All types</option></select></div></div>
<div id="list"></div></aside></section>
<footer>Public reports can overlap. Pins may represent a district or city. Check the original alert before acting. <a href="./assets/europe/coverage.txt" target="_blank">Coverage &amp; credits ↗</a></footer></div><dialog id="panel"><div class="flex"><h2>Source status</h2><button id="close">Close ×</button></div><p>Checks every 15 minutes. A successful response with zero records is different from an unavailable feed. Source links open the raw data.</p><div id="health"></div></dialog>
<dialog id="desk"><div class="flex"><h2>Casebook</h2><button id="done">Close ×</button></div><p>Saved in this browser only. Records are snapshots. Keep confidential information out of this preview.</p><div id="attach"></div><div id="books"></div><button id="backup">Export cases (JSON) ↓</button></dialog>
`;
    this.dispose = mount(root);
  }
  disconnectedCallback() {
    queueMicrotask(() => {
      if (!this.isConnected) this.dispose?.();
    });
  }
}
customElements.define("vigia-europe", EuropeMonitor);
function mount(root) {
  const $ = (id) => root.getElementById(id),
    canvas = $("canvas"),
    ctx = canvas.getContext("2d");
  const colors = {
    Environment: "#86c886",
    Energy: "#e0bd63",
    Transit: "#ff9066",
    Roads: "#ed8e63",
    Marine: "#46b7d3",
    Aviation: "#98aafa",
    Freight: "#c4b172",
    Cyber: "#c995e6",
    Satellite: "#94aebb",
    Humanitarian: "#d57a96",
    Weather: "#56bdfa",
    Seismic: "#ffbb55",
    Flood: "#6e8eff",
    Fire: "#ff6856",
    Civil: "#eb82ad",
    Air: "#5bd6b3",
    Health: "#a283ef",
    Mapping: "#b1c655",
    Drought: "#de9b59",
    Volcano: "#e86742",
    Disaster: "#d08ce5",
  };
  const safe = (v) =>
    String(v ?? "").replace(/[<>&"']/g, (k) => "&#" + k.charCodeAt(0) + ";");
  const href = (url) => (/^https:\/\//.test(url) ? safe(url) : "#");
  let land = [],
    rows = [],
    filtered = [],
    cat = "All",
    active = null,
    snapshot = "",
    pins = [],
    zoom = 1,
    cx = 10,
    cy = 51,
    w,
    h,
    scale;
  const dot = (c) => '<i style="--c:' + colors[c] + '"></i>';
  function point([x, y]) {
    return [w / 2 + (x - cx) * scale, h / 2 + (cy - y) * scale * 1.52];
  }
  const labels = [
    ["PORTUGAL", -8, 39],
    ["SPAIN", -3, 40],
    ["FRANCE", 2, 46],
    ["GERMANY", 10, 51],
    ["POLAND", 19, 52],
    ["ITALY", 12, 43],
    ["NORWAY", 9, 62],
    ["SWEDEN", 16, 61],
    ["FINLAND", 26, 64],
    ["UK", -3, 54],
    ["IRELAND", -9, 53],
    ["UKRAINE", 31, 49],
    ["ROMANIA", 25, 46],
    ["TÜRKIYE", 34, 39],
    ["GREECE", 22, 39],
    ["ICELAND", -19, 65],
    ["ALGERIA", 2, 32],
    ["MOROCCO", -6, 32],
    ["BELARUS", 28, 54],
    ["AUSTRIA", 14, 47.5],
    ["HUNGARY", 19, 47],
    ["DENMARK", 9, 56],
  ];
  function draw() {
    const d = Math.min(devicePixelRatio, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = w * d;
    canvas.height = h * d;
    ctx.scale(d, d);
    scale = Math.min(w / 60, h / 60) * zoom;
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = "#22404e";
    ctx.beginPath();
    for (let i = -90; i <= 90; i += 5) {
      const [x, y] = point([i, i]);
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
    ctx.fillStyle = "#254451";
    ctx.strokeStyle = "#54717d";
    ctx.lineWidth = 0.8;
    for (const ring of land) {
      ctx.beginPath();
      for (const p of ring) ctx.lineTo(...point(p));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = "#a1b6bc";
    ctx.textAlign = "center";
    ctx.font = "bold " + (w < 500 ? 8 : 10) + "px system-ui";
    for (const [name, x, y] of labels) {
      if (scale > 8 || name.length < 7) ctx.fillText(name, ...point([x, y]));
    }
    pins = [];
    for (const a of [...filtered]
      .reverse()
      .sort((a, b) => Number(a === active) - Number(b === active))) {
      if (!a.xy) continue;
      const [x, y] = point(a.xy),
        c = colors[a.cat];
      pins.push({ a, x, y });
      if (x < 0 || y < 0 || x > w || y > h) continue;
      ctx.fillStyle = c + "33";
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, 7);
      ctx.fill();
      ctx.fillStyle = c;
      ctx.strokeStyle = "#132732";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, 4.7, 0, 7);
      ctx.fill();
      ctx.stroke();
      if (active === a) {
        ctx.strokeStyle = "white";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 11, 0, 7);
        ctx.stroke();
      }
    }
    $("mapped").textContent =
      pins.length +
      " geolocated · " +
      (filtered.length - pins.length) +
      " list only";
  }
  function reset() {
    cx = 10;
    cy = 51;
    zoom = 1;
    draw();
  }
  function magnify(n, x = w / 2, y = h / 2) {
    const z = Math.max(0.65, Math.min(25, zoom * n));
    cx += ((x - w / 2) / scale) * (1 - zoom / z);
    cy -= ((y - h / 2) / scale / 1.52) * (1 - zoom / z);
    zoom = z;
    draw();
  }
  $("plus").onclick = () => magnify(1.5);
  $("minus").onclick = () => magnify(1 / 1.5);
  $("reset").onclick = reset;
  canvas.onwheel = (e) => {
    e.preventDefault();
    magnify(e.deltaY < 0 ? 1.18 : 1 / 1.18, e.offsetX, e.offsetY);
  };
  let drag;
  function hit(e) {
    return pins.findLast(
      (p) => Math.hypot(e.offsetX - p.x, e.offsetY - p.y) < 10,
    );
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = [e.offsetX, e.offsetY, cx, cy];
    $("tip").hidden = true;
  };
  canvas.onpointermove = (e) => {
    if (drag) {
      cx = drag[2] - (e.offsetX - drag[0]) / scale;
      cy = drag[3] + (e.offsetY - drag[1]) / scale / 1.52;
      draw();
      return;
    }
    let p = hit(e);
    $("tip").hidden = !p;
    if (p) {
      $("tip").textContent = p.a.title + " · " + p.a.place;
      $("tip").style.left = Math.max(0, Math.min(w - 235, p.x + 12)) + "px";
      $("tip").style.top = Math.max(0, p.y - 55) + "px";
    }
  };
  canvas.onpointerleave = canvas.onpointercancel = () => {
    drag = null;
    $("tip").hidden = true;
  };
  canvas.onpointerup = (e) => {
    if (drag && Math.hypot(e.offsetX - drag[0], e.offsetY - drag[1]) < 5) {
      const p = hit(e);
      if (p) select(p.a, true);
    }
    drag = null;
  };
  function select(a, map = false) {
    active = active === a ? null : a;
    if (active?.xy && !map) {
      [cx, cy] = active.xy;
      zoom = Math.max(zoom, 2);
    }
    const top = $("list").scrollTop;
    render();
    $("list").scrollTop = top;
    const b = root.querySelector(".selected");
    if (b) {
      if (map) b.scrollIntoView({ block: "center" });
      else b.nextElementSibling.scrollIntoView({ block: "nearest" });
    }
  }
  function render() {
    const q = $("search").value.toLowerCase().trim(),
      kind = $("kind").value;
    const base = rows.filter(
      (a) =>
        (!kind || kind === a.kind) &&
        [a.title, a.cat, a.source, a.place, a.note, a.status]
          .join(" ")
          .toLowerCase()
          .includes(q),
    );
    $("cats").innerHTML = [
      "All",
      ...Object.keys(colors).filter(
        (c) => rows.some((a) => a.cat === c) || cat === c,
      ),
    ]
      .map(
        (c) =>
          '<button aria-pressed="' +
          (cat === c) +
          '" data-c="' +
          c +
          '" class="' +
          (cat === c ? "on" : "") +
          '">' +
          (c === "All" ? "" : dot(c)) +
          c +
          " <b>" +
          base.filter((a) => c === "All" || a.cat === c).length +
          "</b></button>",
      )
      .join("");
    $("category").replaceChildren(
      ...Array.from(
        $("cats").children,
        (el) =>
          new Option(el.textContent, el.dataset.c, false, el.dataset.c === cat),
      ),
    );
    $("category").onchange = () => {
      cat = $("category").value;
      filter();
    };
    filtered = base
      .filter((a) => cat === "All" || cat === a.cat)
      .sort(
        (a, b) =>
          ($("sort").selectedIndex ? 0 : b.priority - a.priority) ||
          (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0),
      );
    $("count").textContent = filtered.length + " records";
    $("list").innerHTML =
      filtered
        .map(
          (a, i) =>
            '<button data-report-id="' +
            safe(a.id) +
            '" class="row ' +
            (active === a ? "selected" : "") +
            '" aria-expanded="' +
            (active === a) +
            '" data-i="' +
            i +
            '"><div class="flex"><span>' +
            dot(a.cat) +
            safe(a.cat + " / " + a.kind) +
            "</span><span>" +
            safe(a.status) +
            "</span></div><b>" +
            safe(a.title) +
            '</b><span class="place">' +
            safe(a.place) +
            "</span><small>" +
            safe(a.source) +
            " · " +
            safe(a.date.slice(0, 16).replace("T", " ")) +
            "</small></button>" +
            (active === a
              ? '<div class="detail"><p>' +
                safe(a.note) +
                "</p><p>" +
                safe(
                  a.source === "IPMA"
                    ? "Starts "
                    : a.kind === "Warning"
                      ? "Issued / updated "
                      : "Source time ",
                ) +
                safe(a.date) +
                (a.until ? "<br>Ends " + safe(a.until) : "") +
                '</p><a target="_blank" rel="noopener noreferrer" href="' +
                href(a.link) +
                '">Original source ↗</a> ' +
                (root.host.publicSnapshot && a.id
                  ? '<a href="#/incident-detail?report=' +
                    encodeURIComponent(a.id) +
                    '">Open detail →</a> '
                  : "") +
                '<button id="save">Add to case</button></div>'
              : ""),
        )
        .join("") ||
      "<p>No matching records. Try another category or clear the search.</p>";
    draw();
  }
  $("list").onclick = (e) => {
    if (e.target.id === "save") return desk(active);
    const b = e.target.closest("[data-i]");
    if (b) select(filtered[b.dataset.i]);
  };
  function filter() {
    active = null;
    reset();
    render();
    $("list").scrollTop = 0;
  }
  $("cats").onclick = (e) => {
    const b = e.target.closest("button");
    if (b) {
      cat = b.dataset.c;
      filter();
    }
  };
  $("search").oninput = $("sort").onchange = $("kind").onchange = filter;
  $("sources").onclick = () => $("panel").showModal();
  $("close").onclick = () => $("panel").close();
  $("export").onclick = () => {
    const keys = [
      "source",
      "cat",
      "kind",
      "status",
      "title",
      "place",
      "date",
      "until",
      "note",
      "xy",
      "link",
    ];
    const cell = (v) =>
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
            ...filtered.map((a) => keys.map((k) => cell(a[k])).join(",")),
          ].join("\r\n"),
        ],
        { type: "text/csv" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "vigia-europe.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  async function load() {
    try {
      const data =
        root.host.publicSnapshot ||
        (await fetch("/backend/api/europe/reports", {
          cache: "no-store",
        }).then((r) => {
          if (!r.ok) throw Error("Feed unavailable");
          return r.json();
        }));
      const stale = Date.now() - Date.parse(data.time) > 1200000;
      $("clock").textContent =
        (stale ? "Stale snapshot · " : "Checked ") +
        data.time.slice(0, 16).replace("T", " ") +
        " UTC · 15 min cycle";
      $("clock").className = stale ? "bad" : "";
      if (snapshot === data.time) return;
      snapshot = data.time;
      active = null;
      rows = data.sources.flatMap((s) => s.items);
      const old = $("kind").value;
      $("kind").length = 1;
      for (const k of new Set(rows.map((a) => a.kind)))
        $("kind").add(new Option(k, k));
      $("kind").value = old;
      $("sources").textContent =
        "Sources " +
        data.sources.filter((s) => s.ok).length +
        "/" +
        data.sources.length;
      $("health").innerHTML = data.sources
        .map(
          (s) =>
            '<div class="flex"><a href="' +
            href(s.url) +
            '" target="_blank" rel="noopener noreferrer">' +
            safe(s.name) +
            ' ↗</a><span class="' +
            (s.ok ? "" : "bad") +
            '">' +
            (s.ok ? s.items.length + " records" : "Unavailable") +
            "</span></div>",
        )
        .join("");
      render();
    } catch (e) {
      $("clock").textContent = snapshot
        ? "Refresh failed · showing " + snapshot
        : "Feeds unavailable or starting. Retrying in 20 seconds…";
      $("clock").className = "bad";
    }
  }

  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  fetch("./assets/europe/land.json")
    .then((r) => r.json())
    .then((d) => {
      land = d;
      draw();
    });
  load();
  root.host.addEventListener("snapshot", load);
  const timer = root.host.publicSnapshot ? null : setInterval(load, 20000);
  const storeKey = "vigia.europe.cases.v1";
  let books = [];
  try {
    books = JSON.parse(localStorage.getItem(storeKey) || "[]");
  } catch {}
  function persist() {
    try {
      localStorage.setItem(storeKey, JSON.stringify(books));
    } catch {
      alert("Storage unavailable. Export cases before leaving this page.");
    }
  }
  function desk(record) {
    $("desk").showModal();
    $("attach").innerHTML = record
      ? "<form><b>" +
        safe(record.title) +
        "</b><p>" +
        safe(record.place) +
        '</p><select aria-label="Destination case"><option value="-1">New case</option>' +
        books
          .map(
            (b, i) => '<option value="' + i + '">' + safe(b.name) + "</option>",
          )
          .join("") +
        '</select><input aria-label="Case name" required maxlength="100"><button>Add record</button></form>'
      : "";
    if (record) {
      const form = $("attach").firstChild,
        [dest, name] = form.elements;
      name.value = record.title.slice(0, 100);
      dest.onchange = () => {
        name.hidden = name.disabled = dest.value !== "-1";
      };
      form.onsubmit = (e) => {
        e.preventDefault();
        let book = books[+dest.value];
        if (!book) {
          if (!name.value.trim()) return;
          book = {
            name: name.value.trim(),
            status: "Review",
            notes: "",
            reports: [],
          };
          books.unshift(book);
        }
        if (
          !book.reports.some(
            (r) =>
              r.link === record.link &&
              r.title === record.title &&
              r.place === record.place &&
              r.date === record.date,
          )
        )
          book.reports.push({ ...record, savedAt: new Date().toISOString() });
        persist();
        desk();
      };
    }
    $("books").innerHTML =
      books
        .map(
          (b, i) =>
            '<article><div class="flex"><b>' +
            safe(b.name) +
            '</b><select aria-label="Case status">' +
            ["Review", "Monitoring", "Closed"]
              .map(
                (v) =>
                  "<option " +
                  (b.status === v ? "selected" : "") +
                  ">" +
                  v +
                  "</option>",
              )
              .join("") +
            "</select></div>" +
            b.reports
              .map(
                (r) =>
                  '<p><a target="_blank" rel="noopener noreferrer" href="' +
                  href(r.link) +
                  '">' +
                  safe(r.title) +
                  " ↗</a><br>" +
                  safe(r.place + " · " + r.source + " · " + r.date) +
                  "</p>",
              )
              .join("") +
            '<textarea placeholder="Follow-up notes" aria-label="Follow-up notes" maxlength="4000">' +
            safe(b.notes) +
            "</textarea><button>Remove case</button></article>",
        )
        .join("") ||
      "<p>Select a record and choose Add to case to start a review.</p>";
    $("books")
      .querySelectorAll("article")
      .forEach((el, i) => {
        el.querySelector("select").onchange = (e) => {
          books[i].status = e.target.value;
          persist();
        };
        el.querySelector("textarea").oninput = (e) => {
          books[i].notes = e.target.value;
          persist();
        };
        el.querySelector("button").onclick = () => {
          if (confirm("Remove this case and its notes from this browser?")) {
            books.splice(i, 1);
            persist();
            desk();
          }
        };
      });
  }
  $("cases").onclick = () => desk();
  $("done").onclick = () => $("desk").close();
  $("backup").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(books, null, 2)], { type: "application/json" }),
    );
    a.download = "vigia-cases.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  return () => {
    observer.disconnect();
    root.host.removeEventListener("snapshot", load);
    clearInterval(timer);
  };
}
