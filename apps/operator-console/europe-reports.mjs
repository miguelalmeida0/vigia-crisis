import { readFile } from "node:fs/promises";

// This route has no write access to the exercise or operator database.
export async function europeReports(req, res, writeJson) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET")
    return writeJson(res, 405, { error: "method_not_allowed" });
  try {
    const file = new URL("../../.tmp/europe/situation.json", import.meta.url);
    const snapshot = JSON.parse(await readFile(file, "utf8"));
    return writeJson(res, 200, snapshot);
  } catch {
    return writeJson(res, 503, { error: "collection_pending" });
  }
}
