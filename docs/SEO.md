# Discoverability setup (SEO, AI search, analytics)

The site is already prepared for search engines and AI assistants. This file is the short list of
things that need a human with account access, plus the exact values to paste.

## What is already done

- Semantic HTML, one `<h1>` per page, descriptive titles and descriptions.
- Canonical URLs, Open Graph and Twitter cards, `hreflang`.
- Structured data (`@graph`): `Organization`, `WebSite`, `SoftwareApplication`, `FAQPage`,
  `Article`, `HowTo`, `BreadcrumbList`.
- `robots.txt` with explicit allowances for AI crawlers (GPTBot, OAI-SearchBot, ClaudeBot,
  PerplexityBot, Google-Extended, Applebot, CCBot) and `Content-Signal` for AI use.
- `sitemap.xml` with the home page, `/watch-together` and `/privacy`.
- `llms.txt` and `llms-full.txt` for assistants and RAG systems.
- A content page (`/watch-together`) targeting "watch videos together", "watch party app" and
  "without a VPN".
- IndexNow key file: `62e1b219d1b53918ed055a2ead81bca7.txt` (site root). Do not delete it.
- Search Console: URL-prefix property verified with the HTML tag
  `Mjr5BS-ljj14byI8ODY_BxvJRHdM3p0HuV7LsOgB-qQ`, sitemap submitted.
- First-party analytics: `worker/index.js` records page views in D1 (`hits` table) through
  `POST /api/hit`. No cookies, IP addresses or identifiers. Read it with `npm run stats`.
- Optional Google Analytics 4 and Cloudflare Web Analytics loaders stay dormant until an ID is set.

## 1. Google Search Console (5 minutes)

Google has no API that lets a third party create or verify a property for you, so this step needs
your Google account.

1. Open <https://search.google.com/search-console>.
2. Choose **Add property → URL prefix** and enter
   `https://seekplay.nxxgfwcycvvioyn07.workers.dev/`.
3. Choose **HTML tag**. Two verification tags are already in `website/index.html`,
   `watch-together.html` and `privacy.html`: `Mjr5BS-ljj14byI8ODY_BxvJRHdM3p0HuV7LsOgB-qQ` (the
   verified property) and `hBN9-TvYLzBGSUVr7iDrhVtjUIB74MkzLQUHf3Ujhis`. If Search Console shows a
   different value, add it to all three files and redeploy.
4. Deploy, return to Search Console and click **Verify**.
5. Open **Sitemaps**, enter `sitemap.xml`, and submit. A fresh property may show "Couldn't fetch"
   for a day; the file is served as `application/xml` and is referenced from `robots.txt`.
6. Open **URL inspection**, paste the home page URL and click **Request indexing**. Repeat for
   `/watch-together` and `/privacy`. Google allows roughly ten indexing requests per day; a quota
   error means try again tomorrow.

After verification, the Pages report shows which pages are indexed and the Performance report shows
the queries that found the site.

## 2. Reading the analytics

Every page sends one beacon to `POST /api/hit` with the path and the referrer hostname. The Worker
writes it to the D1 database as a count per day, path and referrer. No cookies, IP addresses or
visitor identifiers are stored, so the numbers are page views, not people.

```sh
npm run stats                # last 30 days
npm run stats -- --days 7    # last week
```

The token lives in the `STATS_TOKEN` Worker secret. Locally it can be kept in
`.stats-token.local` (`STATS_TOKEN=...`, git-ignored) or exported as an environment variable. The
raw report is also available at:

```sh
curl -sS "https://seekplay.nxxgfwcycvvioyn07.workers.dev/api/stats?days=30" \
  -H "Authorization: Bearer $STATS_TOKEN"
```

Rotate the token with `npx wrangler secret put STATS_TOKEN`. Requests without the token get `401`.

If the counter ever needs a reset:

```sh
npx wrangler d1 execute seekplay-analytics --remote --command "DELETE FROM hits;"
```

## 3. Optional third-party analytics

Google Analytics 4 and Cloudflare Web Analytics are both still wired in `analytics.js`, but they
load nothing until an ID is configured in `analytics-config.js`.

**Google Analytics is not reachable from this network.** `analytics.google.com` and
`tagmanager.google.com` return HTTP 403 here (Google does not serve Analytics in some regions,
including Iran), so a property cannot be created from this machine. If it is needed later, run the
setup from a supported network, then paste the measurement ID:

```js
window.SEEKPLAY_ANALYTICS = {
  cloudflare: "",
  ga4: "G-XXXXXXXXXX",
};
```

Deploy afterwards. The consent banner appears by itself and Google Analytics loads only after
**Allow analytics**.

**Cloudflare Web Analytics** needs a dashboard login. Add the site under Web Analytics, copy the
token from the JS snippet and put it in `analytics-config.js` as `cloudflare: "<token>"`. The beacon
is cookie-free and does not need consent. The current Wrangler OAuth token has no analytics scope,
so this cannot be done through the API without logging in to the dashboard.

## 4. Bing Webmaster Tools and IndexNow

IndexNow is already configured. Bing, Yandex and several smaller engines can be notified without an
account after each deploy:

```sh
curl -sS -X POST https://api.indexnow.org/indexnow \
  -H 'Content-Type: application/json' \
  -d '{
    "host": "seekplay.nxxgfwcycvvioyn07.workers.dev",
    "key": "62e1b219d1b53918ed055a2ead81bca7",
    "keyLocation": "https://seekplay.nxxgfwcycvvioyn07.workers.dev/62e1b219d1b53918ed055a2ead81bca7.txt",
    "urlList": [
      "https://seekplay.nxxgfwcycvvioyn07.workers.dev/",
      "https://seekplay.nxxgfwcycvvioyn07.workers.dev/watch-together",
      "https://seekplay.nxxgfwcycvvioyn07.workers.dev/privacy"
    ]
  }'
```

For Bing Webmaster Tools itself, add the site at <https://www.bing.com/webmasters> and verify with
the meta tag or by importing the property from Search Console. A 200 or 202 response from IndexNow
means the URLs were accepted.

## 5. Custom domain (the biggest remaining win)

Free domains no longer exist, and free subdomains (`is-a.dev`, `js.org`, `eu.org`) sit on shared
domains with the same weak authority as `workers.dev`. A real domain costs about $10–15/year and is
the only change that meaningfully raises the ceiling.

If you are a student, the GitHub Student Developer Pack includes a free `.me` domain from Namecheap
for one year. Cloudflare Registrar sells domains at cost.

When you have one:

1. Add the domain as a zone in Cloudflare.
2. In the Worker, add a **Custom Domain** for `seekplay.example` and `www.seekplay.example`.
3. Replace every `seekplay.nxxgfwcycvvioyn07.workers.dev` string in `website/` and
   `docs/` with the new domain (canonical, OG, sitemap, robots, llms files, JSON-LD).
4. Redeploy and re-verify Search Console for the new property, then submit the new sitemap.

## 6. Content that ranks

One product page rarely ranks for competitive queries. The next pages worth writing, in order:

1. **Alternatives comparisons** — "Watch2Gether alternative", "Teleparty alternative", "Kast
   alternative". Be factual and link to the competitors.
2. **Platform-specific guides** — "watch videos together on Windows", "watch movies together on
   Linux", "sync VLC with a friend".
3. **Problem pages** — "watch party without a VPN", "watch a local file with a friend online",
   "sync video playback between two computers".
4. **Use cases** — anime nights, long-distance movie nights, subtitled films.

Each page should have a unique title, description, `Article` + `FAQPage` schema, internal links to
`/watch-together` and the download section, and be added to `sitemap.xml`.

## 7. Backlinks and distribution

- Pin the site URL in the GitHub repository description and README.
- Submit to open-source directories and "awesome" lists relevant to self-hosting and watch parties.
- Post the launch in communities where the app is genuinely useful (r/selfhosted, r/linux,
  Hacker News "Show HN", Product Hunt). Do not spam; answer questions and link the guide.
- Ask anyone who writes about it to link `https://.../watch-together` rather than the raw
  `workers.dev` root.

## 8. Monthly checklist

- Check Search Console → Pages for excluded URLs and fix the cause.
- Check Performance → Queries for pages ranking 5–20 and improve their content.
- Update `lastmod` in `sitemap.xml` when a page changes.
- Re-run the IndexNow command after publishing new pages.
- Keep `llms.txt` version and release date in sync with the latest GitHub release.

## Files

| File | Purpose |
| --- | --- |
| `website/robots.txt` | Crawler rules, AI allowances, sitemap |
| `website/sitemap.xml` | Indexable URLs |
| `website/llms.txt` | Short AI context |
| `website/llms-full.txt` | Full AI context |
| `website/analytics-config.js` | Optional Cloudflare and GA4 IDs |
| `website/analytics.js` | Page-view beacon, consent banner and optional loaders |
| `worker/index.js` | Static asset server plus `/api/hit` and `/api/stats` |
| `worker/schema.sql` | D1 `hits` table |
| `wrangler.jsonc` | Worker entry, assets binding, D1 binding |
| `scripts/site-stats.mjs` | `npm run stats` report |
| `website/watch-together.html` | Main SEO content page |
| `website/privacy.html` | Privacy policy and analytics disclosure |
