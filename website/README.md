# SeekPlay website

A hand-written static site. No framework, build step, trackers, cookie banner or animation
library. It is plain HTML, CSS and a small script that resolves the latest GitHub release.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Home page with release highlights and download links. |
| `connect.html` | Friend-link landing page. Shows the ID from `?peer=` with copy buttons and add steps. |
| `connect.js` | Reads the peer ID from a friend link and powers the copy buttons. |
| `styles.css` | Layout and theme, including dark mode and reduced-motion support. |
| `main.js` | Mobile nav and latest-release lookup. Content is never hidden behind scroll animations. |
| `llms.txt` | Concise project facts for AI agents and answer engines. |
| `robots.txt`, `sitemap.xml` | Crawler discovery. |
| `_headers` | Cloudflare Pages security and caching headers. |

The download button points at the current `x64-setup.exe` asset from the GitHub latest-release
API. If the API is unavailable or rate-limited, the links fall back to the releases page.

## Deploy to Cloudflare (free)

The site is deployed as a static-assets Worker from the repository root:

```powershell
npx wrangler deploy
```

`wrangler.jsonc` points the Worker's assets at `website/`. The current deployment is:

```text
https://seekplay.nxxgfwcycvvioyn07.workers.dev
```

Cloudflare Pages is now part of Cloudflare Workers, so `wrangler pages deploy` delegates to the
same command. If you deploy under a different name or add a custom domain, update `canonical`,
`og:url`, `og:image` and `sitemap.xml` to match.

## Google Search Console

Nobody can guarantee a #1 ranking. The technical work that is actually useful is already here:
crawlable HTML, one canonical URL, descriptive title and meta description, Open Graph tags,
`SoftwareApplication` structured data, `sitemap.xml`, `robots.txt`, `llms.txt`, fast static assets
and real download links.

To submit it:

1. Open [Google Search Console](https://search.google.com/search-console) with the Google account
   that should own the property.
2. Add a **URL prefix** property for the deployed site URL.
3. Verify ownership. With Cloudflare, the easiest option is the HTML file or DNS TXT record.
4. Open **Sitemaps**, submit `sitemap.xml`.
5. Use **URL Inspection → Request indexing** for the home page after each meaningful release.

Ranking then depends mostly on links from other sites, a clear project name and consistent release
activity. Do not buy backlinks or stuff keywords; both can hurt the site.

## Updating the site for a release

- Update the version link in the header, the "What's new" section and the JSON-LD `softwareVersion`.
- Update `llms.txt` with the new version, date and highlights.
- Update `sitemap.xml` `lastmod`.
- Keep the release-notes link pointed at the new tag.
- Replace `assets/launch.mp4` and `assets/launch-poster.jpg` if the launch film changes.

## Design system

`../DESIGN.md` holds the tokens, type scale, spacing, surfaces, motion and accessibility rules this
site is built from. `../docs/design-tooling.md` records which design skills were installed, how they
were run against this page and which findings were fixed or waived.

## Local preview

```powershell
npx serve website
```

Any static file server works. There is nothing to compile.
