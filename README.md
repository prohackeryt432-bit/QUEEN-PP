# MFLIXLK Public Scraper

Standalone Node.js scraper modeled on the uploaded MovieBox scraper's API shape. Uses Node 18+ built-in `fetch`; no npm dependencies and no API key.

## Commands

```bash
node cli.js search "labyrinth"
node cli.js info "https://www.mflixlk.com/2026/12/the-labyrinth-2021.html"
node cli.js downloads "https://www.mflixlk.com/2026/12/the-labyrinth-2021.html"
```

## Module usage

```js
const Mflixlk = require('./mflixlk-scraper');
const mflix = new Mflixlk({ timeout: 20000 });
const results = await mflix.search('labyrinth');
const details = await mflix.info(results.results[0].url);
const links = await mflix.downloads(results.results[0].url);
```

## Important limitations

- This first version parses public Blogger-style HTML pages. Search URL pattern and page selectors are best-effort and need a live test against the current MFLIXLK website.
- Download entries are the public links present on the page; this version does not resolve ad shorteners, defeat host protections, or bypass access restrictions.
- If the website returns HTTP 403 or an anti-bot challenge to the Hostless server, the scraper reports that clearly rather than trying to evade it.
