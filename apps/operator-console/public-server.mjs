// Local, read-only operator profile. Never start, connect to, or seed PostGIS here.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { europeReports } from "./europe-reports.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const port = Number(process.env.PORT || 4193);
const preview = process.env.CODEX_PREVIEW_HOST;
if (preview && !/^[a-z0-9]+--3000--preview\.chatgpt\.site$/.test(preview))
  throw Error("Invalid preview host");
const host = preview ? "0.0.0.0" : "127.0.0.1";
const index = (await readFile(root + "index.html", "utf8"))
  .replace('<html lang="en">', '<html lang="en" data-profile="public">')
  .replace(/<link rel="stylesheet" href="[^"]+" \/>/g, "")
  .replace(
    "</head>",
    '<link rel="stylesheet" href="/leaflet.css"><link rel="stylesheet" href="/styles/approved/public.css"></head>',
  );
const bundle = await build({
  entryPoints: [root + "src/app.js"],
  write: false,
  bundle: true,
  format: "esm",
  target: "es2022",
  plugins: [
    {
      name: "maplibre",
      setup(b) {
        b.onResolve(
          { filter: /assets\/vendor\/maplibre-gl\/maplibre-gl\.mjs$/ },
          () => ({
            path: "/assets/vendor/maplibre-gl/maplibre-gl.mjs",
            external: true,
          }),
        );
      },
    },
  ],
});
const types = {
  css: "text/css",
  json: "application/json",
  svg: "image/svg+xml",
  txt: "text/plain",
  mjs: "text/javascript",
  png: "image/png",
};
function reply(res, status, data, type = "text/plain") {
  res.writeHead(status, { "content-type": type + "; charset=utf-8" });
  res.end(data);
}
const server = createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://tile.openstreetmap.org; base-uri 'none'; form-action 'none'; object-src 'none'",
  );
  if (
    ![
      preview || "127.0.0.1:" + port,
      ...(preview ? [] : ["localhost:" + port]),
    ].includes(req.headers.host)
  )
    return reply(res, 421, "Unexpected host");
  if (!["GET", "HEAD"].includes(req.method))
    return reply(res, 405, "Read only");
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    if (path === "/backend/api/europe/reports")
      return await europeReports(req, res, (r, status, d) =>
        reply(r, status, JSON.stringify(d), "application/json"),
      );
    if (path === "/" || path === "/index.html")
      return reply(res, 200, index, "text/html");
    if (path === "/src/app.js")
      return reply(res, 200, bundle.outputFiles[0].contents, "text/javascript");
    if (path === "/leaflet.css")
      return reply(
        res,
        200,
        await readFile(
          new URL(
            "../../node_modules/leaflet/dist/leaflet.css",
            import.meta.url,
          ),
        ),
        "text/css",
      );
    const type = types[path.split(".").at(-1)];
    if (
      !type ||
      !/^\/(assets|styles)\/[a-zA-Z0-9_./-]+$/.test(path) ||
      path.includes("..")
    )
      return reply(res, 404, "Unavailable");
    return reply(res, 200, await readFile(root + path), type);
  } catch {
    return reply(res, 404, "Unavailable");
  }
});
let collector;
server.listen(port, host, () => {
  console.log(
    "VIGIA Operator Command · public feeds · http://127.0.0.1:" + port + "/",
  );
  if (!preview) {
    collector = spawn("python3", ["-B", "scripts/europe/monitor.py"], {
      cwd: new URL("../../", import.meta.url),
      stdio: "inherit",
    });
    collector.on("exit", (code) => {
      if (server.listening) console.error("Feed collector stopped", code);
    });
  }
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    server.close();
    server.closeAllConnections();
    collector?.kill();
  });
