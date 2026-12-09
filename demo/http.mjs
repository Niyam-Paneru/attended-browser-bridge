import http from "node:http";

export function problem(status, error, message) {
  return Object.assign(new Error(message), { status, code: error });
}

export async function readJson(req) {
  if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
    throw problem(415, "json_required", "Send application/json.");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) throw problem(413, "body_too_large", "The request must be smaller than 8 KiB.");
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw problem(400, "invalid_json", "The request is not valid JSON."); }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw problem(400, "invalid_request", "Send a JSON object.");
  }
  return body;
}

export function json(res, status, data) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(JSON.stringify(data));
}

// A fresh Node HTTP request, one call to end(), no retry, no redirect following.
// setTimeout alone would only emit an event; destroy() explicitly aborts this request.
export function requestOnce(url, { method = "GET", body, timeoutMs = 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(url, { method, agent: false, headers: data === undefined ? {} : {
      "content-type": "application/json", "content-length": Buffer.byteLength(data),
    } });
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve(result);
    };
    const timer = setTimeout(() => req.destroy(Object.assign(new Error("response_timeout"), { code: "RESPONSE_TIMEOUT" })), timeoutMs);
    req.on("error", error => finish(error));
    req.on("response", res => {
      const chunks = [];
      let size = 0;
      res.on("data", chunk => {
        size += chunk.length;
        if (size > 65536) { req.destroy(new Error("response_too_large")); return; }
        chunks.push(chunk);
      });
      res.on("error", error => finish(error));
      res.on("end", () => {
        try { finish(null, { status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) }); }
        catch { finish(new Error("invalid_response_json")); }
      });
    });
    req.end(data);
  });
}
