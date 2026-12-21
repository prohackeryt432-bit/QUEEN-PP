'use strict';

/**
 * MFLIXLK public-page scraper
 * Node.js >= 18, built-in fetch only. Reads public HTML pages; does not bypass
 * login, CAPTCHA, paywalls, anti-bot challenges, or other access controls.
 */

const DEFAULT_BASE = 'https://www.mflixlk.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

class MflixlkError extends Error {
  constructor(message, extra = {}) {
    super(message);
    this.name = 'MflixlkError';
    Object.assign(this, extra);
  }
}

function decodeEntities(value = '') {
  return String(value)
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function stripHtml(value = '') {
  return decodeEntities(String(value)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/(?:p|div|h[1-6]|li|article|section)>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[\t\r ]+/g, ' ')
    .replace(/\n\s*/g, '\n')
    .trim();
}

function attr(tag, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = String(tag).match(re);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : '';
}

function absoluteUrl(value, base) {
  if (!value) return '';
  try {
    const u = new URL(decodeEntities(value).replace(/&amp;/g, '&'), base);
    return ['http:', 'https:'].includes(u.protocol) ? u.href : '';
  } catch {
    return '';
  }
}

function metaContent(html, key) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const name = (attr(tag, 'property') || attr(tag, 'name') || attr(tag, 'itemprop')).toLowerCase();
    if (name === key.toLowerCase()) return attr(tag, 'content');
  }
  return '';
}

function findBlock(html, selectors) {
  for (const selector of selectors) {
    const re = /<(div|article|section|main)\b[^>]*class=["']([^"']*)["'][^>]*>/gi;
    let m;
    while ((m = re.exec(html))) {
      if (!m[2].split(/\s+/).includes(selector)) continue;
      const tagName = m[1].toLowerCase();
      const tokenRe = new RegExp(`<\\/?${tagName}\\b[^>]*>`, 'gi');
      tokenRe.lastIndex = re.lastIndex;
      let depth = 1;
      let token;
      while ((token = tokenRe.exec(html))) {
        if (/^<\//.test(token[0])) depth--;
        else if (!/\/>$/.test(token[0])) depth++;
        if (depth === 0) return html.slice(m.index, tokenRe.lastIndex);
      }
    }
  }
  return '';
}

function pageTitle(html) {
  const block = findBlock(html, ['post-title', 'entry-title']);
  const heading = block.match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i);
  return stripHtml(heading ? heading[1] : metaContent(html, 'og:title') || (html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
}

function parseAnchors(html, base) {
  const out = [];
  const re = /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0].slice(0, m[0].indexOf('>') + 1);
    const href = absoluteUrl(m[1] ?? m[2] ?? m[3], base);
    if (!href) continue;
    out.push({ url: href, text: stripHtml(m[4]), rel: attr(tag, 'rel'), title: attr(tag, 'title') });
  }
  return out;
}

function isPostUrl(value, base) {
  try {
    const u = new URL(value);
    const b = new URL(base);
    return u.hostname.replace(/^www\./, '') === b.hostname.replace(/^www\./, '') && /\/\d{4}\/\d{1,2}\/[a-z0-9-]+\.html$/i.test(u.pathname);
  } catch { return false; }
}

function qualityFrom(text, url) {
  const s = `${text} ${url}`;
  const m = s.match(/(?:2160|1440|1080|720|540|480|360)\s*p?/i);
  return m ? m[0].replace(/\s+/g, '').toLowerCase().replace(/p?$/, 'p') : '';
}

class Mflixlk {
  constructor(options = {}) {
    this.base = (options.base || DEFAULT_BASE).replace(/\/$/, '');
    this.timeout = Number(options.timeout) || 20000;
    this.lang = options.lang || 'en-US,en;q=0.9,si;q=0.8';
  }

  async _get(url, referer = this.base + '/') {
    let response;
    try {
      response = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(this.timeout),
        headers: {
          'User-Agent': UA,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': this.lang,
          'Referer': referer,
          'Cache-Control': 'no-cache'
        }
      });
    } catch (error) {
      throw new MflixlkError(`Could not reach MFLIXLK: ${error.message}`, { cause: error });
    }
    const html = await response.text();
    if (response.status === 403) {
      throw new MflixlkError('MFLIXLK returned HTTP 403 to this server. This scraper does not bypass access restrictions; test from a permitted network or ask the site operator for access.', { status: 403, url: response.url });
    }
    if (!response.ok) throw new MflixlkError(`MFLIXLK returned HTTP ${response.status}`, { status: response.status, url: response.url, body: html.slice(0, 500) });
    if (/cf-chl-|just a moment\.\.\.|verify you are human/i.test(html.slice(0, 12000))) {
      throw new MflixlkError('MFLIXLK returned an anti-bot challenge page; scraper will not attempt to bypass it.', { status: response.status, url: response.url });
    }
    return { html, url: response.url || url, status: response.status };
  }

  /** Search public Blogger-style result pages. */
  async search(keyword, options = {}) {
    const q = String(keyword || '').trim();
    if (!q) throw new MflixlkError('Search keyword is required.');
    const page = Math.max(1, Number(options.page) || 1);
    const url = new URL('/search', this.base);
    url.searchParams.set('q', q);
    if (page > 1) url.searchParams.set('max-results', String((page - 1) * 10 + 10));
    const { html, url: finalUrl } = await this._get(url.href);
    const anchors = parseAnchors(html, finalUrl);
    const seen = new Set();
    const results = [];
    for (const a of anchors) {
      if (!isPostUrl(a.url, this.base) || seen.has(a.url)) continue;
      seen.add(a.url);
      const title = a.text || a.title;
      if (!title || /read more|continue reading/i.test(title)) continue;
      results.push({ title, url: a.url, slug: new URL(a.url).pathname.split('/').pop().replace(/\.html$/i, '') });
    }
    return { query: q, page, count: results.length, results };
  }

  /** Extract public metadata and links from a post page. */
  async info(input) {
    const url = this._postUrl(input);
    const { html, url: finalUrl } = await this._get(url);
    const body = findBlock(html, ['post-body', 'entry-content', 'post-content']) || html;
    const title = pageTitle(html);
    const anchors = parseAnchors(body, finalUrl);
    const tags = anchors.filter(a => /\/search\/label\//i.test(a.url)).map(a => a.text).filter(Boolean);
    const links = anchors.filter(a => !isPostUrl(a.url, this.base));
    const published = metaContent(html, 'article:published_time') || (() => {
      const m = html.match(/<time\b[^>]*datetime=["']([^"']+)["']/i);
      return m ? decodeEntities(m[1]) : '';
    })();
    const image = absoluteUrl(metaContent(html, 'og:image') || metaContent(html, 'twitter:image'), finalUrl);
    const description = stripHtml(metaContent(html, 'og:description') || metaContent(html, 'description') || body).slice(0, 2500);
    const downloads = links.map((a, i) => ({
      label: a.text || a.title || `Link ${i + 1}`,
      quality: qualityFrom(a.text, a.url),
      host: (() => { try { return new URL(a.url).hostname; } catch { return ''; } })(),
      url: a.url
    })).filter(x => x.url);
    const subtitles = downloads.filter(x => /subtitle|subtitles|\.srt(?:$|\?)|\.zip(?:$|\?)/i.test(`${x.label} ${x.url}`));
    return {
      title,
      url: finalUrl,
      type: /series|season|episode|tv/i.test(`${title} ${description}`) ? 'tv' : 'movie',
      year: (title.match(/\b(19|20)\d{2}\b/) || [])[0] || '',
      published,
      poster: image,
      overview: description,
      categories: [...new Set(tags)],
      downloads,
      subtitles
    };
  }

  /** Return available public download/host links found on the post page. */
  async downloads(input) {
    const info = typeof input === 'object' && input.downloads ? input : await this.info(input);
    return {
      title: info.title,
      url: info.url,
      downloads: info.downloads || [],
      subtitles: info.subtitles || []
    };
  }

  _postUrl(input) {
    const raw = typeof input === 'object' ? input.url || input.link : input;
    if (!raw) throw new MflixlkError('A MFLIXLK post URL is required.');
    let url;
    try { url = new URL(String(raw), this.base); } catch { throw new MflixlkError('Invalid post URL.'); }
    if (!['http:', 'https:'].includes(url.protocol) || !isPostUrl(url.href, this.base)) {
      throw new MflixlkError('Only public MFLIXLK post URLs are supported.');
    }
    return url.href;
  }
}

module.exports = Mflixlk;
module.exports.Mflixlk = Mflixlk;
module.exports.MflixlkError = MflixlkError;
module.exports.stripHtml = stripHtml;
module.exports.parseAnchors = parseAnchors;
