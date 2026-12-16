// SeekPlay site worker: serves the static site and records cookie-free page views.
//
// Routes:
//   POST /api/hit    – records one page view (no IP, no cookies, no identifiers)
//   GET  /api/stats  – aggregate report, requires the STATS_TOKEN secret
//   *                – static assets from ./website

const BOT_PATTERN = /bot|crawl|spider|slurp|headless|lighthouse|preview|monitor/i;
const MAX_PATH = 120;
const MAX_REFERRER = 120;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function normalisePath(value) {
  if (typeof value !== "string" || !value.startsWith("/")) return null;
  let path = value.split("?")[0].split("#")[0];
  if (path.length > MAX_PATH) path = path.slice(0, MAX_PATH);
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path || "/";
}

function normaliseReferrer(value) {
  if (typeof value !== "string" || !value) return "";
  try {
    const host = new URL(value).hostname.toLowerCase().replace(/^www\./, "");
    if (!host || host.endsWith("workers.dev")) return "";
    return host.slice(0, MAX_REFERRER);
  } catch (error) {
    return "";
  }
}

async function recordHit(request, env) {
  if (request.method !== "POST" && request.method !== "GET") {
    return json({ ok: false }, 405);
  }

  const userAgent = request.headers.get("user-agent") || "";
  if (!userAgent || BOT_PATTERN.test(userAgent)) return json({ ok: true, skipped: "bot" });

  const purpose = request.headers.get("sec-purpose") || request.headers.get("purpose") || "";
  if (/prefetch|prerender/i.test(purpose)) return json({ ok: true, skipped: "prefetch" });

  let payload = {};
  if (request.method === "POST") {
    try {
      payload = await request.json();
    } catch (error) {
      payload = {};
    }
  } else {
    const url = new URL(request.url);
    payload = { p: url.searchParams.get("p"), r: url.searchParams.get("r") };
  }

  const path = normalisePath(payload.p);
  if (!path) return json({ ok: false }, 400);
  if (path.startsWith("/api/")) return json({ ok: true, skipped: "api" });

  const referrer = normaliseReferrer(payload.r);
  const day = new Date().toISOString().slice(0, 10);

  try {
    await env.DB.prepare(
      `INSERT INTO hits (day, path, referrer, views) VALUES (?, ?, ?, 1)
       ON CONFLICT(day, path, referrer) DO UPDATE SET views = views + 1`,
    )
      .bind(day, path, referrer)
      .run();
  } catch (error) {
    return json({ ok: false, error: "write failed" }, 500);
  }

  return json({ ok: true });
}

async function reportStats(request, env) {
  const url = new URL(request.url);
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "") || url.searchParams.get("token") || "";
  if (!env.STATS_TOKEN || token !== env.STATS_TOKEN) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 30, 1), 365);

  const daily = await env.DB.prepare(
    `SELECT day, SUM(views) AS views FROM hits
     WHERE day >= date('now', ?) GROUP BY day ORDER BY day`,
  )
    .bind(`-${days} days`)
    .all();

  const pages = await env.DB.prepare(
    `SELECT path, SUM(views) AS views FROM hits
     WHERE day >= date('now', ?) GROUP BY path ORDER BY views DESC LIMIT 20`,
  )
    .bind(`-${days} days`)
    .all();

  const referrers = await env.DB.prepare(
    `SELECT referrer, SUM(views) AS views FROM hits
     WHERE day >= date('now', ?) AND referrer != '' GROUP BY referrer ORDER BY views DESC LIMIT 20`,
  )
    .bind(`-${days} days`)
    .all();

  const total = (daily.results || []).reduce((sum, row) => sum + Number(row.views || 0), 0);

  return json({
    ok: true,
    days,
    total,
    daily: daily.results || [],
    pages: pages.results || [],
    referrers: referrers.results || [],
  });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    if (pathname === "/api/hit") return recordHit(request, env);
    if (pathname === "/api/stats") return reportStats(request, env);
    if (pathname.startsWith("/api/")) return json({ ok: false, error: "not found" }, 404);

    return env.ASSETS.fetch(request);
  },
};
