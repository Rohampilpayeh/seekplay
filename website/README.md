# SeekPlay website

A hand-written static site. No framework, build step, trackers, cookie banner or animation
library. It is plain HTML, CSS and a small script that resolves the latest GitHub release.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Home page with release highlights and download links. |
| `styles.css` | Layout and theme, including dark mode and reduced-motion support. |
| `main.js` | Mobile nav, subtle scroll reveal, latest-release lookup. |
| `llms.txt` | Concise project facts for AI agents and answer engines. |
| `robots.txt`, `sitemap.xml` | Crawler discovery. |
| `_headers` | Cloudflare Pages security and caching headers. |

The download button points at the current `x64-setup.exe` asset from the GitHub latest-release
API. If the API is unavailable or rate-limited, the links fall back to the releases page.

## Deploy to Cloudflare Pages (free)

From the repository root:

```powershell
npx wrangler pages deploy website --project-name=seekplay
```

The first run creates the project and prints a `*.pages.dev` URL. Set the same URL as the
`canonical`, `og:url`, `og:image` and sitemap location if the project name differs. To use a custom
domain later, add it in the Cloudflare Pages dashboard and update those URLs.

For automatic deployments, connect the repository in **Workers & Pages → Pages → Connect to Git**
and set the output directory to `website` with no build command.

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

- Update the version in the hero, the "What's new" section and the JSON-LD `softwareVersion`.
- Update `llms.txt` with the new version, date and highlights.
- Update `sitemap.xml` `lastmod`.
- Keep the release-notes link pointed at the new tag.

## Local preview

```powershell
npx serve website
```

Any static file server works. There is nothing to compile.
