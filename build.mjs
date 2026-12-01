// Builds the Zen Visuals site into ./dist
// Uses only Node's built-in modules, so there is nothing to install.
// Run locally with:  node build.mjs
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync, existsSync, openSync, readSync, closeSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT = join(ROOT, 'dist');
// The public address used for Google, sharing previews and the sitemap.
const SITE_URL = (process.env.SITE_URL || 'https://zenvisuals.co.uk').replace(/\/$/, '');
const TODAY = new Date().toISOString().slice(0, 10);
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const modified = (slug) => { try { return execSync(`git log -1 --format=%cs -- content/pages/${slug}.json`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || TODAY; } catch { return TODAY; } };

const load = (f) => JSON.parse(readFileSync(join(ROOT, 'content', f), 'utf8'));
const site = load('site.json');
const { films } = load('films.json');
const { photos } = load('photos.json');
const { reviews } = load('reviews.json');
const faqFile = existsSync(join(ROOT, 'content', 'faq.json')) ? load('faq.json') : { faqs: [] };
const faqs = faqFile.faqs || [];
const faqTitle = faqFile.title || 'Questions';
const pagesDir = join(ROOT, 'content', 'pages');
const landingPages = existsSync(pagesDir)
  ? readdirSync(pagesDir).filter((f) => f.endsWith('.json')).sort().map((f) => load('pages/' + f)).filter((p) => p.slug)
  : [];
// the business showreel (set on the video production page) is also played from the homepage
const bizReel = (landingPages.find((p) => p.showreel) || {}).showreel || null;

// ---------- helpers ----------
const esc = (s = '') => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const abs = (u) => (/^https?:/.test(u) ? u : SITE_URL + u);
const isoDuration = (s) => `PT${Math.floor(s / 60)}M${Math.round(s % 60)}S`;
const fileOf = (webPath) => join(ROOT, webPath.replace(/^\//, ''));

// Read width/height of a JPEG or PNG so images reserve space while loading.
function imageSize(webPath) {
  try {
    const file = fileOf(webPath);
    if (!existsSync(file)) return null;
    const fd = openSync(file, 'r');
    const buf = Buffer.alloc(256 * 1024);
    const n = readSync(fd, buf, 0, buf.length, 0);
    closeSync(fd);
    if (buf[0] === 0x89 && buf[1] === 0x50) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i < n) {
        if (buf[i] !== 0xff) { i++; continue; }
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
          return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
        }
        i += 2 + len;
      }
    }
  } catch { /* fall through */ }
  return null;
}
const dims = (p) => { const d = imageSize(p); return d ? ` width="${d.w}" height="${d.h}"` : ''; };

// <picture> with lighter WebP versions when they exist (photo-800.webp / photo-1600.webp).
function pic(src, alt, { cls = '', sizes = '100vw', eager = false, load = '' } = {}) {
  const base = src.replace(/\.(jpe?g|png)$/i, '');
  const variants = [800, 1600, 2400].filter((w) => existsSync(fileOf(`${base}-${w}.webp`)));
  const img = `<img src="${esc(src)}" alt="${esc(alt)}"${dims(src)}${cls ? ` class="${cls}"` : ''} ${eager ? 'fetchpriority="high"' : load === 'eager' ? 'loading="eager"' : 'loading="lazy"'} decoding="async">`;
  if (!variants.length) return img;
  const srcset = variants.map((w) => `${esc(base)}-${w}.webp ${w}w`).join(', ');
  return `<picture><source type="image/webp" srcset="${srcset}" sizes="${sizes}">${img}</picture>`;
}

const playIcon = (size = 14) =>
  `<svg class="i-play" width="${size}" height="${size}" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 1.5v11l9-5.5z" fill="currentColor"/></svg>`;

// The wordmark, traced from the logo so it stays sharp at any size. It takes the colour of the text around it.
const LOGO_SVG = readFileSync(join(ROOT, 'media', 'brand', 'logo.svg'), 'utf8');
const logo = (cls, label = 'Zen Visuals') => LOGO_SVG.replace('<path ', '<path pathLength="1" ').replace('<svg ', label
  ? `<svg class="${cls}" role="img" aria-label="${esc(label)}" focusable="false" `
  : `<svg class="${cls}" aria-hidden="true" focusable="false" `);

// Set the last few words of a heading in italic; they type themselves out when the heading arrives.
const emLast = (text, n = 2, attr = 'data-type') => {
  const w = String(text).trim().split(/\s+/);
  if (w.length <= n) return `<em ${attr}>${esc(text)}</em>`;
  return `${esc(w.slice(0, -n).join(' '))} <em ${attr}>${esc(w.slice(-n).join(' '))}</em>`;
};
// Short muted loops cut from the films, for the chapters that play as you scroll.
const loopFor = (f) => {
  const slug = (f.video || '').split('/').pop().replace(/\.mp4$/, '');
  const base = join(ROOT, 'media', 'films', 'loops', slug);
  return existsSync(base + '.mp4') ? { desktop: `/media/films/loops/${slug}.mp4`, mobile: existsSync(base + '-mobile.mp4') ? `/media/films/loops/${slug}-mobile.mp4` : `/media/films/loops/${slug}.mp4` } : null;
};
// the wordmarks shade from sage into warm cream and copper, like the italic accents in the headings;
// the hero one also carries a soft sheen that crosses it once, after it has come into focus
const markTone = (id) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="140" x2="957" y2="370"><stop offset="0" stop-color="#C9C8B4"/><stop offset="0.5" stop-color="#F1E6D4"/><stop offset="1" stop-color="#D9A88A"/></linearGradient>`;
const toned = (svg, id, extra = '') => {
  const d = (svg.match(/ d="([^"]+)"/) || [])[1];
  return svg
    .replace('fill="currentColor"', `fill="url(#${id})"`)
    .replace(/(<svg[^>]*>)/, `$1<defs>${markTone(id)}${extra ? extra.defs : ''}</defs>`)
    .replace('</svg>', `${extra && d ? `<path fill-rule="evenodd" fill="url(#${extra.id})" d="${d}" aria-hidden="true"/>` : ''}</svg>`);
};
// The two stars in the wordmark are lifted out of the hero logo so they can arrive after it and catch the light.
const starSplit = (d) => {
  const subs = d.split(/(?=M)/).filter((x) => x.trim());
  const isStar = (sp) => {
    const n = (sp.match(/-?\d+\.?\d*/g) || []).map(Number);
    const xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    return w < 80 && h < 80 && Math.min(...xs) > 300; // small shapes right of the "i" dot
  };
  return { body: subs.filter((x) => !isStar(x)).join(''), stars: subs.filter(isStar) };
};
const heroLogo = () => {
  const svg = toned(logo('hero-logo', 'Zen Visuals'), 'mark-tone', {
    id: 'mark-sheen',
    defs: `<linearGradient id="mark-sheen" gradientUnits="userSpaceOnUse" x1="-700" y1="0" x2="-200" y2="140"><stop offset="0" stop-color="#FFF6E8" stop-opacity="0"/><stop offset="0.5" stop-color="#FFF6E8" stop-opacity="0.9"/><stop offset="1" stop-color="#FFF6E8" stop-opacity="0"/><animate data-sheen attributeName="x1" values="-700;957" dur="2.4s" begin="indefinite" fill="freeze" calcMode="spline" keySplines="0.45 0 0.25 1"/><animate data-sheen attributeName="x2" values="-200;1457" dur="2.4s" begin="indefinite" fill="freeze" calcMode="spline" keySplines="0.45 0 0.25 1"/></linearGradient><filter id="star-glow" x="-150%" y="-150%" width="400%" height="400%"><feGaussianBlur stdDeviation="9"/></filter>`,
  });
  const d = (svg.match(/ d="([^"]+)"/) || [])[1];
  if (!d) return svg;
  const { body, stars } = starSplit(d);
  if (!stars.length) return svg;
  const starsSvg = stars.map((sp, i) => `<g class="hero-star hero-star-${i + 1}" aria-hidden="true"><path class="star-glow" d="${sp}" fill="#FFE6CC" filter="url(#star-glow)"/><path class="star-body" d="${sp}" fill="url(#mark-tone)"/><path class="star-core" d="${sp}" fill="#FFF9F0"/></g>`).join('');
  return svg.split(` d="${d}"`).join(` d="${body}"`).replace('</svg>', `${starsSvg}</svg>`);
};
const footerLogo = () => toned(logo('footer-logo', 'Zen Visuals'), 'foot-tone');
const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
const chapters = (list) => `<div class="chapters" data-chapters style="--n:${list.length}">
    <div class="chapters-stage">
      <div class="letterbox letterbox-top" aria-hidden="true"><span data-ch-title>${esc(list[0].title)}</span><span class="letterbox-right"><span data-ch-meta>${esc(kind(list[0]))}${list[0].duration_seconds ? ` · ${minutes(list[0].duration_seconds)}` : ''}</span></span></div>
      ${list.map((f, i) => { const l = loopFor(f); return `<div class="chapter${i === 0 ? ' is-active' : ''}" data-chapter="${i}" data-title="${esc(f.title)}" data-meta="${esc(kind(f))}${f.duration_seconds ? ` · ${minutes(f.duration_seconds)}` : ''}">
        <div class="chapter-media">
          ${pic(f.poster, `Still from ${f.title}, ${kind(f).toLowerCase()} by Zen Visuals`, { sizes: '100vw', load: 'eager' })}
          ${l ? `<video class="chapter-loop" data-src="${esc(l.desktop)}" data-src-mobile="${esc(l.mobile)}" muted loop playsinline preload="none" aria-hidden="true"></video>` : ''}
        </div>
        <div class="chapter-card">
          <p class="chapter-kicker">${esc(kind(f))}${f.duration_seconds ? ` · ${minutes(f.duration_seconds)}` : ''}</p>
          <h3 class="chapter-title">${esc(f.title)}</h3>
          ${f.description ? `<p class="chapter-desc">${esc(f.description)}</p>` : ''}
          <button type="button" class="btn btn-light" ${filmAttrs(f)}>${playIcon(11)}Play the film</button><a class="chapter-more" href="${filmPath(f)}">The story<span class="sr"> of ${esc(f.title)}</span></a>
        </div>
      </div>`; }).join('\n      ')}
      <div class="letterbox letterbox-bottom" aria-hidden="true">
        <span class="ch-dots">${list.map((f, i) => `<span class="ch-dot${i === 0 ? ' is-on' : ''}"><span class="ch-dot-fill" data-ch-fill="${i}"></span></span>`).join('')}</span>
        <span class="letterbox-right">${roman.slice(0, list.length).map((r, i) => `<span class="ch-num${i === 0 ? ' is-on' : ''}" data-ch-num="${i}">${r}</span>`).join('')}</span>
      </div>
    </div>
  </div>`;

const minutes = (s) => (s ? `${Math.max(1, Math.round(s / 60))} min` : '');
const filmAttrs = (f) => `data-film-src="${esc(f.video)}" data-film-title="${esc(f.title)}" data-film-poster="${esc(f.poster)}"`;
const kind = (f) => (f.category === 'commercial' ? 'Commercial film' : 'Wedding film');
// every film has its own page at /films/<video file name>/
const filmSlug = (f) => (f.video || f.title).split('/').pop().replace(/\.mp4$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const filmPath = (f) => `/films/${filmSlug(f)}/`;
const slugify = (x) => String(x).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Films as an index of names, with one frame that shows the film you point at.
const filmIndex = (list) => `<div class="index" data-index>
    <ul class="index-list" role="list">
      ${list.map((f, i) => `<li class="index-row${i === 0 ? ' is-active' : ''}" data-i="${i}" data-reveal>
        <button type="button" class="index-btn" ${filmAttrs(f)} aria-label="Play ${esc(f.title)}, ${esc(kind(f).toLowerCase())}, ${minutes(f.duration_seconds)}">
          <span class="index-thumb">${pic(f.poster, `Still from ${f.title}, ${kind(f).toLowerCase()}`, { sizes: '(max-width: 760px) 100vw, 1px' })}</span>
          <span class="index-name">${esc(f.title)}</span>
          <span class="index-meta">${kind(f)}${f.duration_seconds ? ` · ${minutes(f.duration_seconds)}` : ''}</span>
        </button>
        <a class="index-more" href="${filmPath(f)}">The film's page<span class="sr">: ${esc(f.title)}</span></a>
      </li>`).join('\n      ')}
    </ul>
    <div class="index-frame" aria-hidden="true">
      ${list.map((f, i) => `<div class="index-shot${i === 0 ? ' is-active' : ''}">${pic(f.poster, '', { sizes: '(max-width: 760px) 1px, 40vw' })}</div>`).join('\n      ')}
      <span class="index-play">${playIcon(12)} Play film</span>
    </div>
  </div>`;

// Photographs placed in staggered pairs, like prints on a wall. Clicking opens them larger.
// Portraits take four columns; a landscape takes seven when it leads a pair and four when it follows.
const isTall = (p) => { const d = imageSize(p.image); return d ? d.h > d.w : p.size === 'tall'; };
const shot = (p, j, col) => `<figure class="shot shot-${j + 1} ${isTall(p) ? 'shot--tall' : 'shot--wide'}" style="--col:${col}">
        <button type="button" class="shot-btn" data-photo="${esc(p.image)}" data-alt="${esc(p.alt)}" aria-label="View larger: ${esc(p.alt)}">
          <span class="shot-frame">${pic(p.image, p.alt, { sizes: '(max-width: 760px) 100vw, 58vw' })}</span>
        </button>
      </figure>`;
// The gallery runs as a reel: scrolling down carries the photographs sideways past the lens.
const stagger = (items) => `<div class="reel" data-reel style="--n:${items.length}">
  <div class="reel-stage">
    <div class="reel-bar reel-bar--top" aria-hidden="true"><span>Photographs</span><span><span data-reel-i>01</span> / ${String(items.length).padStart(2, '0')}</span></div>
    <div class="reel-track" data-reel-track>
      ${items.map((p, i) => `<figure class="reel-frame ${isTall(p) ? 'is-tall' : 'is-wide'}" data-reel-frame>
        <button type="button" class="reel-btn" data-photo="${esc(p.image)}" data-alt="${esc(p.alt)}" aria-label="View larger: ${esc(p.alt)}">
          <span class="reel-pic">${pic(p.image, p.alt, { sizes: '(max-width: 760px) 90vw, 60vw' })}</span>
        </button>
      </figure>`).join('\n      ')}
    </div>
    <div class="reel-bar reel-bar--bottom" aria-hidden="true"><span class="reel-progress"><span data-reel-fill></span></span><span class="reel-hint">Scroll</span></div>
  </div>
</div>`;

const faqList = (items) => `<div class="faq-list">
    ${items.map((f) => `<details class="faq-item" data-reveal>
      <summary><h3>${esc(f.question)}</h3><span class="chev" aria-hidden="true"></span></summary>
      <div class="faq-a"><p>${esc(f.answer)}</p></div>
    </details>`).join('\n    ')}
  </div>`;
const faqSchema = (items) => ({
  '@type': 'FAQPage',
  mainEntity: items.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })),
});

// ---------- data ----------
const venueList = existsSync(join(ROOT, 'content', 'venues.json')) ? (load('venues.json').venues || []) : [];
const venues = [...venueList.map((x) => ({ ...x, slug: x.slug || slugify(x.name) })),
  ...[...new Map(films.filter((f) => f.venue && !venueList.some((x) => slugify(x.name) === slugify(f.venue))).map((f) => [slugify(f.venue), { name: f.venue, slug: slugify(f.venue), town: f.location || '', worked: true }])).values()]];
const venuesIn = (area) => venues.filter((x) => (x.area || '').toLowerCase() === String(area || '').toLowerCase());
const venuePath = (name) => `/venues/${slugify(name)}/`;

const featured = films.find((f) => f.featured) || films[0];
const weddingFilms = films.filter((f) => f.category === 'wedding' && f !== featured);
const commercialFilms = films.filter((f) => f.category === 'commercial' && f !== featured);
const firstCommercial = commercialFilms[0];
const weddingPhotos = photos.filter((p) => p.category === 'wedding');
const commercialPhotos = photos.filter((p) => p.category === 'commercial');
const c = site.contact;
const telHref = 'tel:' + c.phone.replace(/[^0-9+]/g, '');
const pageUrl = (slug) => `${SITE_URL}/${slug}/`;
const pageBySlug = (s) => landingPages.find((p) => p.slug === s);
const pagesOf = (kind) => landingPages.filter((p) => (p.kind || 'service') === kind);
const servicePages = pagesOf('service'), areaPages = pagesOf('area'), guidePages = pagesOf('guide');
const pageLinks = (list) => list.map((p) => `<a href="/${esc(p.slug)}/">${esc(p.nav_label || p.h1)}</a>`).join('\n      ');

const ratingValue = (String(site.reviews.rating_text || '').match(/^([0-9.]+)/) || [])[1];
const reviewCount = (String(site.reviews.rating_text || '').match(/from\s+([0-9]+)/) || [])[1];
const business = {
  '@type': 'ProfessionalService',
  '@id': SITE_URL + '/#business',
  name: 'Zen Visuals',
  founder: [
    { '@type': 'Person', name: 'Ben', jobTitle: 'Wedding photographer and videographer', description: 'Photographer and videographer since 2014', worksFor: { '@id': SITE_URL + '/#business' } },
    { '@type': 'Person', name: 'Zuzia', jobTitle: 'Wedding photographer and videographer', description: 'Behind the camera since 2023', worksFor: { '@id': SITE_URL + '/#business' } },
  ],
  foundingDate: '2014',
  knowsAbout: ['Wedding photography', 'Wedding videography', 'Wedding films', 'Video production', 'Promotional films', 'Product photography', 'Colour grading', 'Sound design'],
  ...(ratingValue ? { aggregateRating: { '@type': 'AggregateRating', ratingValue, reviewCount, bestRating: '5', worstRating: '1' } } : {}),
  review: reviews.map((r) => ({ '@type': 'Review', author: { '@type': 'Person', name: r.name }, reviewBody: r.text, reviewRating: { '@type': 'Rating', ratingValue: '5', bestRating: '5' } })),
  ...(c.town === 'Belper' ? { geo: { '@type': 'GeoCoordinates', latitude: 53.0236, longitude: -1.4816 } } : {}),
  priceRange: `${(site.pricing.packages.find((x) => /photo/i.test(x.name) && !/\+|film/i.test(x.name)) || {}).price}–${(site.pricing.packages.find((x) => /\+/.test(x.name)) || {}).price}`,
  description: site.seo.description,
  url: SITE_URL + '/',
  image: SITE_URL + site.seo.share_image,
  logo: SITE_URL + '/media/brand/logo-ink.png',
  telephone: c.phone,
  email: c.email,
  areaServed: [c.town, 'Derbyshire', 'United Kingdom'].filter(Boolean),
  address: { '@type': 'PostalAddress', ...(c.town ? { addressLocality: c.town } : {}), addressRegion: 'Derbyshire', addressCountry: 'GB' },
  sameAs: [site.social.facebook, site.social.instagram, site.social.google_business].filter(Boolean),
  makesOffer: site.pricing.packages.map((p) => ({
    '@type': 'Offer',
    name: 'Wedding ' + p.name,
    price: p.price.replace(/[^0-9.]/g, ''),
    priceCurrency: 'GBP',
  })),
};
const website = { '@type': 'WebSite', '@id': SITE_URL + '/#website', url: SITE_URL + '/', name: 'Zen Visuals', publisher: { '@id': SITE_URL + '/#business' } };
const videoSchema = (f) => ({
  '@type': 'VideoObject',
  name: f.title,
  description: f.description || `${f.title}, filmed by Zen Visuals.`,
  thumbnailUrl: abs(f.poster),
  contentUrl: abs(f.video),
  uploadDate: f.date_added || '2026-10-19',
  ...(f.duration_seconds ? { duration: isoDuration(f.duration_seconds) } : {}),
  publisher: { '@id': SITE_URL + '/#business' },
});
const ldScript = (graph) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>`;

// ---------- shared page parts ----------
// ---------- speed: inline the stylesheet, version the script, lighter posters ----------
// The stylesheet is small once squeezed, so it travels inside each page: nothing blocks the first paint.
const minCss = (css) => css
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ')
  .replace(/\s*([{};,])\s*/g, '$1')
  .replace(/;}/g, '}')
  .trim();
const CSS = minCss(readFileSync(join(ROOT, 'src', 'styles.css'), 'utf8'));
const JS_V = createHash('sha1').update(readFileSync(join(ROOT, 'src', 'main.js'))).digest('hex').slice(0, 10);
// a photo's lighter WebP copy at the given width, when the build has one
const webpOf = (src, w = 1600) => {
  if (!src) return src;
  const v = src.replace(/\.(jpe?g|png)$/i, '') + `-${w}.webp`;
  return existsSync(fileOf(v)) ? v : src;
};
const FONTS = 'https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Geist:wght@400..600&display=swap';

const head = ({ title, description, url, image, graph, preload, ogType = 'website', video = null, noRibbon = false }) => `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<script>(function(){var d=document.documentElement,n=navigator,l=false;d.classList.add('js');try{if((n.deviceMemory&&n.deviceMemory<=4)||(n.hardwareConcurrency&&n.hardwareConcurrency<=4)||(n.connection&&n.connection.saveData))l=true;if(!l){var g=document.createElement('canvas').getContext('webgl',{failIfMajorPerformanceCaveat:true});if(!g)l=true;else{var e=g.getExtension('WEBGL_debug_renderer_info');if(e&&/swiftshader|llvmpipe|software|basic render|mesa offscreen/i.test(g.getParameter(e.UNMASKED_RENDERER_WEBGL)))l=true;var x=g.getExtension('WEBGL_lose_context');x&&x.loseContext();}}}catch(z){}if(l)d.classList.add('lite');})()</script>
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="index, follow, max-image-preview:large, max-video-preview:-1">
<link rel="canonical" href="${url}">
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="Zen Visuals">
<meta property="og:locale" content="en_GB">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${abs(image)}">
<meta property="og:image:alt" content="${esc(title)}">
${video ? `<meta property="og:video" content="${abs(video)}">\n<meta property="og:video:type" content="video/mp4">\n` : ''}<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${abs(image)}">
<meta name="theme-color" content="#1A1916">
<link rel="icon" href="/media/brand/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/media/brand/favicon-32.png" sizes="32x32">
<link rel="apple-touch-icon" href="/media/brand/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preload" as="style" href="${FONTS}" onload="this.onload=null;this.rel='stylesheet'">
<noscript><link rel="stylesheet" href="${FONTS}"></noscript>
<meta name="view-transition" content="same-origin">
<style>${CSS}</style>
${preload ? `<link rel="preload" as="image" href="${esc(webpOf(preload, 800))}" media="(max-width: 760px)" fetchpriority="high">
<link rel="preload" as="image" href="${esc(webpOf(preload, 1600))}" media="(min-width: 761px)" fetchpriority="high">` : ''}
${ldScript(graph)}
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
${noRibbon ? '' : ribbon()}
`;

// base = '' on the homepage (links jump within the page) and '/' elsewhere.
// The top menu has been removed: navigation lives in the page itself and the footer.
const topbar = () => '';

// Reviews: weddings pages show wedding reviews under the big quote; the business page leads with a business review.
const stars = (cls = 'stars') => `<span class="${cls}" role="img" aria-label="5 out of 5 stars">${'<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.5l2.6 5.6 6.1.7-4.5 4.2 1.2 6L10 15l-5.4 3 1.2-6-4.5-4.2 6.1-.7z"/></svg>'.repeat(5)}</span>`;
const firstSentence = (t) => { const m = String(t).match(/^.+?[.!?](\s|$)/); return m && m[0].length < String(t).length ? [m[0].trim(), String(t).slice(m[0].length).trim()] : [String(t), '']; };
const reviewsBlock = (kind = 'all') => {
  const list = kind === 'all' ? reviews : reviews.filter((r) => (r.category || 'wedding') === kind);
  if (!list.length) return '';
  const lead = kind === 'commercial'
    ? { quote: list[0].text, name: list[0].name }
    : { quote: site.reviews.featured_quote, name: site.reviews.featured_name };
  const rest = kind === 'commercial' ? list.slice(1) : list;
  const score = (String(site.reviews.rating_text).match(/[0-9.]+/) || ['5.0'])[0];
  const count = String(site.reviews.rating_text).replace(/^[0-9.]+\s*/, '');
  const bg = site.reviews.background;
  return `<section class="voices voices--bold" id="reviews" aria-labelledby="reviews-title">
  ${bg ? `<div class="voices-bg" aria-hidden="true">${pic(bg, '', { sizes: '100vw' })}</div>` : ''}
  <div class="voices-top">
    <h2 class="h-display voices-title" id="reviews-title">Kind <em data-type>words</em><span class="sr">: reviews from our couples and clients</span></h2>
    <a class="voices-score" data-reveal ${site.social.google_business ? `href="${esc(site.social.google_business)}" rel="noopener" target="_blank"` : ''}>
      <span class="voices-num">${esc(score)}</span>
      <span class="voices-of">${stars()}<span>${esc(count)}</span></span>
    </a>
  </div>
  <figure class="voice-lead">
    <span class="voice-mark" aria-hidden="true">“</span>
    <blockquote><p class="split-lead" data-split>${esc(lead.quote)}</p></blockquote>
    <figcaption data-reveal><span class="voice-rule" aria-hidden="true"></span>${esc(lead.name)}</figcaption>
  </figure>
  ${rest.length ? `<div class="voice-cards">
    ${rest.map((r, i) => { const [hook, more] = firstSentence(r.text); return `<figure class="voice-card" data-reveal style="--d:${i * 90}ms">
      ${stars('stars stars--sm')}
      <blockquote><p class="voice-hook">“${esc(hook)}${more ? '' : '”'}</p>${more ? `<p class="voice-more">${esc(more)}”</p>` : ''}</blockquote>
      <figcaption>${esc(r.name)}</figcaption>
    </figure>`; }).join('\n    ')}
  </div>` : ''}
</section>
`;
};
// Pricing as one sentence. Pick photographs, film or both and the sentence and price follow.
const pkg = (re) => site.pricing.packages.find((p) => re(p.name)) || {};
const offers = {
  both: { ...pkg((n) => /\+/.test(n)), words: ['Photo and film,', 'the whole day'] },
  photo: { ...pkg((n) => /photo/i.test(n) && !/\+|film/i.test(n)), words: ['Photography,', 'the whole day'] },
  film: { ...pkg((n) => /^film$/i.test(n.trim())), words: ['A film of', 'the whole day'] },
};
const num = (p) => Number(String(p || '').replace(/[^0-9.]/g, '')) || 0;
// ---- the offer: a percentage off every package until a date, with a countdown ----
const promo = site.promo && site.promo.enabled && site.promo.percent > 0 && new Date(site.promo.ends) > new Date() ? site.promo : null;
const gbp = (n) => '£' + Math.round(n).toLocaleString('en-GB');
const off = (p) => promo ? Math.floor(num(p) * (100 - promo.percent) / 100) : num(p);   // rounded down to the pound
const promoEnds = promo ? new Date(promo.ends) : null;
const promoEndsText = promo ? promoEnds.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/London' }) : '';
const ribbon = () => promo ? `<script type="application/json" data-promo>${JSON.stringify({ ends: promo.ends, percent: promo.percent })}</script><a class="ribbon" href="#pricing" data-promo-ribbon><span class="ribbon-text">${esc(promo.ribbon || promo.title)}</span><span class="ribbon-clock" aria-label="time left"><span class="sr">Ends in </span><span data-countdown>…</span></span></a>` : '';
for (const o of Object.values(offers)) o.pack = `${o.name} (${promo ? gbp(off(o.price)) + ', ' + promo.percent + '% off' : o.price})`;
const saving = num(offers.photo.price) + num(offers.film.price) - num(offers.both.price);
const offerText = (o) => `${o.description || ''}${o === offers.both && saving > 0 ? ` Booking both saves £${saving.toLocaleString('en-GB')}.` : ''}`;
const pricingBlock = (withCommercial = true) => `<section class="offer" id="pricing" data-offer aria-labelledby="pricing-title">
  <div class="offer-pick" role="group" aria-label="What would you like?" data-reveal>
    <button type="button" class="pick" aria-pressed="true" data-pick="photo">Photography</button>
    <button type="button" class="pick" aria-pressed="true" data-pick="film">Film</button>
  </div>
  <h2 class="offer-title" id="pricing-title" aria-live="polite" data-reveal><span class="sr">Wedding photography and film prices: </span><span class="offer-words" data-offer-words>${esc(offers.both.words[0])} <em data-type>${esc(offers.both.words[1])}</em></span> <span class="price-chip">${promo ? `<s class="was" data-offer-was>${esc(offers.both.price)}</s> ` : ''}<span data-offer-price>${promo ? gbp(off(offers.both.price)) : esc(offers.both.price)}</span></span></h2>
  ${promo ? `<p class="offer-promo" data-reveal><strong>${esc(promo.title)}</strong> <span>${esc(promo.text)}</span> <span class="offer-clock"><span class="sr">Ends in </span><span data-countdown>…</span></span></p>` : ''}
  <div class="offer-foot" data-reveal>
    <div class="offer-copy">
      <p class="offer-text" data-offer-text>${esc(offerText(offers.both))}</p>
      <p class="offer-note">${esc(site.pricing.intro)} Half secures your date; the rest is due any time up to two weeks after the wedding.${pageBySlug('wedding-photographer-videographer-prices-derbyshire') ? ` <a href="/wedding-photographer-videographer-prices-derbyshire/">See everything that's included</a>.` : ''}</p>
    </div>
    <div class="offer-actions">
      <p class="offer-sum" data-offer-sum aria-live="polite"><span>Your estimate${promo ? ` <em data-offer-saving>(${promo.percent}% off)</em>` : ''}</span> <strong data-offer-total>${promo ? gbp(off(offers.both.price)) : esc(offers.both.price)}</strong></p>
      <a href="#contact" class="btn btn-accent" data-enquiry="Wedding">${esc(site.pricing.button_text)}</a>
      ${withCommercial ? `<a href="#contact" class="text-link" data-enquiry="Advert / promo film">Commercial work is quoted per project</a>` : ''}
    </div>
  </div>
  ${(site.pricing.extras || []).length ? `<div class="offer-extras" data-extras data-reveal>
    <h3 class="extras-title">${esc(site.pricing.extras_title || 'Extras')}</h3>
    <ul class="extras">
      ${site.pricing.extras.map((x) => `<li><label class="extra"><input type="checkbox" data-extra value="${esc(x.name)} (${promo ? '+' + gbp(off(x.price)) + ', ' + promo.percent + '% off' : esc(x.price)})" data-value-full="${esc(x.name)} (${esc(x.price)})" data-price="${off(x.price)}" data-full="${num(x.price)}"><span class="extra-tick" aria-hidden="true"></span><span class="extra-name">${esc(x.name)}</span><span class="extra-price">${promo ? `<s class="was">${esc(x.price)}</s> +${gbp(off(x.price))}` : esc(x.price)}</span><span class="extra-text">${esc(x.description || '')}</span></label></li>`).join('\n      ')}
    </ul>
  </div>` : ''}
  <script type="application/json" data-offer-data>${JSON.stringify(Object.fromEntries(Object.entries(offers).map(([k, o]) => [k, { words: o.words, price: promo ? gbp(off(o.price)) : o.price, full: o.price, n: off(o.price), nFull: num(o.price), pack: `${o.name} (${promo ? gbp(off(o.price)) + ', ' + promo.percent + '% off' : o.price})`, packFull: `${o.name} (${o.price})`, text: offerText(o) }]))).replace(/</g, '\\u003c')}</script>
</section>
`;

const editBlock = () => {
  const e = site.editing;
  if (!e || !e.title) return '';
  const film = films.find((f) => /robyn-gabriel/.test(f.video || '')) || featured;
  const l = loopFor(film);
  const widths = [9, 6, 11, 7, 8, 12, 6, 9, 7, 10, 8, 7];
  const music = [22, 31, 27, 20];
  return `<section class="edit" id="editing" data-edit aria-labelledby="edit-title">
  <div class="edit-head">
    <h2 class="h-display" id="edit-title">${emLast(e.title, 1)}</h2>
    <p data-reveal>${esc(e.text || '')}</p>
  </div>
  <div class="suite" data-reveal aria-hidden="true">
    <div class="suite-bar"><span class="suite-lights"><i></i><i></i><i></i></span><span class="suite-name">${esc(film.title)} · timeline</span><span class="suite-tc" data-edit-tc>00:00:00:00</span></div>
    <div class="suite-viewer">${pic(film.poster, '', { sizes: '(max-width: 760px) 100vw, 900px' })}${l ? `<video class="suite-loop" data-src="${l.desktop}" data-src-mobile="${l.mobile}" muted loop playsinline preload="none"></video>` : ''}</div>
    <div class="suite-timeline">
      <div class="suite-ruler"></div>
      <div class="track track-v">${widths.map((w, i) => `<span class="clip" style="flex:${w};background-image:url(/media/edit/frame-${String(i + 1).padStart(2, '0')}.webp)"></span>`).join('')}</div>
      <div class="track track-a"><span class="clip clip-wave"></span></div>
      <div class="track track-m">${music.map((w) => `<span class="clip" style="flex:${w}"></span>`).join('')}</div>
      <div class="track track-s">${[[4, 'Dress'], [18, 'Rings'], [33, 'Kiss'], [47, 'Confetti'], [71, 'Champagne'], [86, 'First dance']].map(([x, n]) => `<span class="sfx" style="left:${x}%">${n}</span>`).join('')}</div>
      <div class="playhead"></div>
    </div>
  </div>
  ${e.note ? `<p class="edit-note" data-reveal>${esc(e.note)}</p>` : ''}
  ${e.steps && e.steps.length ? `<ol class="steps edit-steps">
    ${e.steps.map((st) => `<li class="step" data-reveal><h3 class="h-head">${esc(st.title)}</h3><p>${esc(st.text)}</p></li>`).join('\n    ')}
  </ol>` : ''}
  ${e.sound && e.sound.title ? `<div class="sound" data-sound>
    <h3 class="h-display sound-title" data-reveal>${emLast(e.sound.title, 1)}</h3>
    <div class="sound-body">
      <p data-reveal>${esc(e.sound.text || '')}</p>
      ${(e.sound.moments || []).length ? `<ul class="moments" data-reveal>${e.sound.moments.map((m, i) => `<li style="--i:${i}">${esc(m)}</li>`).join('')}</ul>` : ''}
    </div>
  </div>` : ''}
</section>
`;
};

const bookingBlock = () => (site.booking && site.booking.steps && site.booking.steps.length ? `<section class="booking" id="booking" aria-labelledby="booking-title">
  <h2 class="h-display" id="booking-title">${emLast(site.booking.title || 'How booking works', 2)}</h2>
  <ol class="steps">
    ${site.booking.steps.map((st) => `<li class="step" data-reveal><h3 class="h-head">${esc(st.title)}</h3><p>${esc(st.text)}</p></li>`).join('\n    ')}
  </ol>
</section>
` : '');

const faqBlock = (title, items) => `<section class="faq" id="faq" aria-labelledby="faq-title">
  <h2 class="h-display faq-title" id="faq-title">${emLast(title, 2)}</h2>
  ${faqList(items)}
</section>
`;

const bizForm = () => `<form class="contact-form" name="business-enquiry" method="POST" action="/thank-you/" data-netlify="true" netlify-honeypot="company-website" data-reveal>
      <input type="hidden" name="form-name" value="business-enquiry">
      <p class="hidden-field"><label>Leave this empty <input name="company-website" tabindex="-1" autocomplete="off"></label></p>
      <div class="field-row">
        <label>Name<input type="text" name="name" autocomplete="name" required></label>
        <label>Business<input type="text" name="company" autocomplete="organization"></label>
      </div>
      <div class="field-row">
        <label>Email<input type="email" name="email" autocomplete="email" required></label>
        <label>Phone (optional)<input type="tel" name="phone" autocomplete="tel"></label>
      </div>
      <div class="field-row">
        <label>What do you need?<select name="need">${['Brand film', 'Advert or promo film', 'Social media content', 'Customer or explainer film', 'Event coverage', 'Photography', 'Not sure yet'].map((t) => `<option>${t}</option>`).join('')}</select></label>
        <label>When by?<select name="timescale">${['Not fixed', 'Within a month', '1–3 months', '3+ months'].map((t) => `<option>${t}</option>`).join('')}</select></label>
      </div>
      <label>Rough budget (optional)<select name="budget">${['Not sure yet', 'Under £1,000', '£1,000–£2,500', '£2,500–£5,000', '£5,000+'].map((t) => `<option>${t}</option>`).join('')}</select></label>
      <label>Tell us about the project<textarea name="message" rows="4" required placeholder="What you do, who it's for, and where it will be seen"></textarea></label>
      <button type="submit" class="btn btn-light">Ask for a quote</button>
      <p class="form-status" role="status" aria-live="polite" hidden></p>
    </form>`;

const contactAndFooter = (enquiryDefault = '', business = false) => `<section class="contact" id="contact" aria-labelledby="contact-title">
  <div class="contact-top">
    <h2 class="h-display contact-title" id="contact-title">${esc(c.title)} <em data-type>${esc(c.title_emphasis)}</em></h2>
    <div class="contact-intro" data-reveal>
      <p>${business ? 'Tell us about your business and what you need, and we’ll come back to you with ideas and a quote.' : 'Tell us your date, your venue and what you have in mind. Weddings, adverts, promo films and events.'}</p>
    </div>
    ${business ? bizForm() : `<form class="contact-form" name="enquiry" method="POST" action="/thank-you/" data-netlify="true" netlify-honeypot="company-website" data-reveal>
      <input type="hidden" name="form-name" value="enquiry">
      <p class="hidden-field"><label>Leave this empty <input name="company-website" tabindex="-1" autocomplete="off"></label></p>
      <div class="field-row">
        <label>Name<input type="text" name="name" autocomplete="name" required></label>
        <label>Email<input type="email" name="email" autocomplete="email" required></label>
      </div>
      <div class="field-row">
        <label>Enquiry<select name="enquiry-type" id="enquiry-type">${c.enquiry_types.map((t) => `<option${t === enquiryDefault ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label>Date<input type="text" name="date" placeholder="DD / MM / YYYY" inputmode="numeric"></label>
      </div>
      <div class="calc-sum" data-calc data-default-pack="${esc((promo ? offers.both : offers.both).pack || '')}" data-default-total="${off((site.pricing.packages.find((x) => x.highlight) || site.pricing.packages[0]).price)}">
        <p><span class="calc-sum-label">Your wedding</span> <span class="calc-sum-pick" data-calc-pick></span></p>
        <p class="calc-sum-total"><strong data-calc-total>${gbp(off((site.pricing.packages.find((x) => x.highlight) || site.pricing.packages[0]).price))}</strong> <a href="#pricing" class="calc-sum-change" data-calc-change>Change</a></p>
        <input type="hidden" name="package" data-calc-package value="">
        <input type="hidden" name="extras" data-calc-extras value="">
        <input type="hidden" name="estimate" data-calc-estimate value="">
      </div>
      <label>Phone (optional)<input type="tel" name="phone" autocomplete="tel"></label>
      <label>Message<textarea name="message" rows="4" required></textarea></label>
      <button type="submit" class="btn btn-light">Send enquiry</button>
      <p class="form-status" role="status" aria-live="polite" hidden></p>
    </form>`}
  </div>
  <a class="contact-email" href="mailto:${esc(c.email)}" data-reveal>${esc(c.email).replace('@', '@<wbr>')}</a>
  <div class="contact-corners">
    <p><a href="${telHref}">${esc(c.phone)}</a>${c.email_2 ? `<a href="mailto:${esc(c.email_2)}">${esc(c.email_2)}</a>` : ''}</p>
    <p>${esc(c.area)}</p>
    <p>
      ${site.social.instagram ? `<a href="${esc(site.social.instagram)}" rel="noopener" target="_blank">Instagram</a>` : ''}
      ${site.social.facebook ? `<a href="${esc(site.social.facebook)}" rel="noopener" target="_blank">Facebook</a>` : ''}
      ${site.social.google_business ? `<a href="${esc(site.social.google_business)}" rel="noopener" target="_blank">Google reviews</a>` : ''}
    </p>
  </div>
</section>
</main>
<footer class="footer">
  <div class="footer-cols">
    ${servicePages.length ? `<nav class="footer-col" aria-label="Services"><p>Services</p>
      ${pageLinks(servicePages)}
    </nav>` : ''}
    ${areaPages.length ? `<nav class="footer-col" aria-label="Areas"><p>Where we work</p>
      ${pageLinks(areaPages)}
    </nav>` : ''}
    ${guidePages.length ? `<nav class="footer-col" aria-label="Guides"><p>Guides</p>
      ${venues.length ? '<a href="/venues/">Wedding venues</a>' : ''}
      ${pageLinks(guidePages)}
    </nav>` : ''}
    <nav class="footer-col" aria-label="Films"><p>Films</p>
      ${films.filter((f) => f.category === 'wedding').map((f) => `<a href="${filmPath(f)}">${esc(f.title)}</a>`).join('\n      ')}
    </nav>
    <div class="footer-col"><p>Contact</p><a href="${telHref}">${esc(c.phone)}</a><a href="mailto:${esc(c.email)}">${esc(c.email)}</a>${c.email_2 ? `<a href="mailto:${esc(c.email_2)}">${esc(c.email_2)}</a>` : ''}</div>
    <div class="footer-col"><p>Follow</p>
      ${site.social.instagram ? `<a href="${esc(site.social.instagram)}" rel="noopener" target="_blank">Instagram</a>` : ''}
      ${site.social.facebook ? `<a href="${esc(site.social.facebook)}" rel="noopener" target="_blank">Facebook</a>` : ''}
      ${site.social.google_business ? `<a href="${esc(site.social.google_business)}" rel="noopener" target="_blank">Google reviews</a>` : ''}
    </div>
    ${site.contact.areas && !areaPages.length ? `<div class="footer-col"><p>Where we work</p><span>${esc(site.contact.areas)}</span></div>` : ''}
  </div>
  <div class="footer-mark" data-footer-mark>
    ${footerLogo()}
  </div>
  <div class="footer-bg" aria-hidden="true">
    <video class="footer-reel" data-src="${esc(site.hero.reel_mobile || site.hero.reel)}" poster="${esc(webpOf(site.hero.reel_poster, 800))}" muted loop playsinline preload="none"></video>
  </div>
  <p class="footer-legal"><span>© ${new Date().getFullYear()} Zen Visuals · Wedding photographers &amp; videographers in ${esc(c.town || 'Derbyshire')}, Derbyshire</span><span>Website by <a href="https://seamlinestudios.co.uk" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline;text-underline-offset:3px">Seamline Studio</a></span></p>
</footer>
`;

const dialogsAndScripts = () => `
<dialog class="player" id="player" aria-label="Film player">
  <div class="player-bar">
    <span class="player-title" id="player-title"></span>
    <button type="button" class="btn btn-ghost" data-close>Close</button>
  </div>
  <video id="player-video" controls playsinline preload="none"></video>
</dialog>

<dialog class="lightbox" id="lightbox" aria-label="Photo viewer">
  <button type="button" class="btn btn-ghost lightbox-close" data-close>Close</button>
  <img id="lightbox-img" alt="">
  <button type="button" class="lightbox-nav lightbox-prev" data-light-prev aria-label="Previous photo"><span aria-hidden="true">‹</span></button>
  <button type="button" class="lightbox-nav lightbox-next" data-light-next aria-label="Next photo"><span aria-hidden="true">›</span></button>
  <p class="lightbox-count" data-light-count aria-live="polite"></p>
</dialog>

<script>window.ZEN_THANKS = ${JSON.stringify(c.thank_you)};</script>
<script src="/assets/main.js?v=${JS_V}" defer></script>
</body>
</html>
`;

const moreLink = (slug, text) => { const p = pageBySlug(slug); return p ? `<a href="/${esc(p.slug)}/" class="text-link">${esc(text || p.nav_label)}</a>` : ''; };

// ---------- homepage ----------
const homeGraph = [business, website, ...films.filter((f) => f.video).map(videoSchema)];
if (faqs.length) homeGraph.push(faqSchema(faqs));
const chapterFilms = [featured, ...films.filter((f) => f !== featured && f.category === 'wedding')].slice(0, 4);
const otherFilms = films.filter((f) => !chapterFilms.includes(f));
const galleryPhotos = weddingPhotos.filter((p) => p.image !== site.weddings.image);

const home = head({ title: site.seo.title, description: site.seo.description, url: SITE_URL + '/', image: site.seo.share_image, graph: homeGraph, preload: site.hero.reel_poster })
+ topbar('') + `
<main id="main">

<section class="hero" id="top" data-hero>
  <div class="hero-film">
    <video class="hero-video" data-desktop="${esc(site.hero.reel)}" data-mobile="${esc(site.hero.reel_mobile || site.hero.reel)}" autoplay muted loop playsinline webkit-playsinline disablepictureinpicture disableremoteplayback preload="auto" aria-hidden="true" data-poster-mobile="${esc(webpOf(site.hero.reel_poster, 800))}" data-poster="${esc(webpOf(site.hero.reel_poster, 1600))}"></video>
    <script>(function (v) {
      var phone = window.matchMedia('(max-width: 760px)').matches;
      v.poster = phone ? v.dataset.posterMobile : v.dataset.poster;
      v.muted = true; v.defaultMuted = true; v.setAttribute('muted', '');
      v.src = phone ? v.dataset.mobile : v.dataset.desktop;
      var start = function () { var p = v.play(); if (p && p.catch) p.catch(function () {}); };
      start();
      // Low Power Mode and some browsers block autoplay: try again on the first touch or scroll.
      var retry = function () { if (v.paused && !v.currentTime) start(); };
      ['touchstart', 'scroll', 'click'].forEach(function (e) { window.addEventListener(e, retry, { passive: true, once: true }); });
      document.addEventListener('visibilitychange', function () { if (!document.hidden) retry(); });
    })(document.currentScript.previousElementSibling);</script>
    <noscript><style>.hero-video { display: none; }</style></noscript>
  </div>
  <div class="hero-copy">
    <h1 class="hero-title" data-load style="--d:1900ms"><span data-type-now data-type-delay="2200">${esc(site.hero.tagline)}</span></h1>
    <p class="hero-sub" data-load style="--d:2050ms">Zuzia and Ben, based in ${esc(c.town || 'Derbyshire')}, behind the camera since 2014.</p>
    <button type="button" class="btn btn-light hero-play" data-load style="--d:2200ms" ${filmAttrs(site.hero.film || featured)}>${playIcon(11)}${esc(site.hero.button_text)}</button>
  </div>
  <div class="hero-mark" data-hero-mark>${heroLogo()}</div>
  <div class="curtain curtain-top" aria-hidden="true"></div>
  <div class="curtain curtain-bottom" aria-hidden="true"></div>
</section>

<section class="intro" id="weddings" aria-labelledby="weddings-title">
  <div class="intro-top">
    <h2 class="h-display" id="weddings-title">Your whole <em data-type>wedding day</em></h2>
    <p class="intro-note" data-reveal>${esc(site.weddings.text)}</p>
  </div>
  <dl class="facts">
    <div data-reveal><dt>Whole day</dt><dd>From getting ready to the last dance</dd></div>
    <div data-reveal><dt>3–6 min</dt><dd>The length of your wedding film</dd></div>
    <div data-reveal><dt>3–6 weeks</dt><dd>Until your photos and film arrive</dd></div>
    <div data-reveal><dt>From ${esc(offers.photo.price || '')}</dt><dd>One price for the day, never by the hour</dd></div>
  </dl>
  <div class="intro-bottom">
    <div class="intro-links" data-reveal>
      ${venues.some((x) => x.worked) ? `<p class="intro-kicker">Venues we've worked at</p>
      <ul class="intro-venues" role="list">${venues.filter((x) => x.worked).map((x) => `<li><a href="${venuePath(x.name)}">${esc(x.name)}</a></li>`).join('')}<li><a href="/venues/">All Derbyshire venues</a></li></ul>` : (site.weddings.venues ? `<p>${esc(site.weddings.venues)}</p>` : '')}
      <div class="link-row">
        <a href="#contact" class="btn btn-accent" data-enquiry="Wedding">${esc(site.weddings.link_text)}</a>
        ${moreLink('wedding-videographer-derbyshire', 'Wedding films')}
        ${moreLink('wedding-photographer-derbyshire', 'Wedding photography')}
      </div>
    </div>
    <figure class="intro-pic" data-shutter>
      <span class="shot-frame">${pic(site.weddings.image, site.weddings.image_alt, { sizes: '(max-width: 760px) 100vw, 58vw' })}</span>
    </figure>
  </div>
</section>

<section class="films" id="films" aria-labelledby="films-title">
  <div class="films-head">
    <h2 class="h-display" id="films-title">Our <em data-type>films</em><span class="sr">: wedding and commercial films from Derbyshire</span></h2>
    <p data-reveal>Three wedding films, told as chapters. Scroll through them, or press play to watch one in full.</p>
  </div>
  ${chapters(chapterFilms)}
  <div class="index-head"><h3 class="h-head" data-reveal>Films for <em>businesses</em></h3></div>
  ${bizReel ? `<button type="button" class="reel-tile" data-reveal ${filmAttrs({ video: bizReel.video, title: 'Business showreel', poster: bizReel.poster })} aria-label="Play our business showreel">
    ${pic(bizReel.tile || bizReel.poster, '', { sizes: '(max-width: 760px) 100vw, 88vw' })}
    <span class="reel-tile-shade" aria-hidden="true"></span>
    <span class="reel-tile-copy"><span class="reel-tile-kicker">Business showreel</span><span class="reel-tile-title">Brand films, adverts <em>&amp; social content</em></span></span>
    <span class="reel-tile-play" aria-hidden="true">${playIcon(16)}<span>Watch the showreel</span></span>
  </button>` : ''}
  ${filmIndex(otherFilms)}
  <div class="commercial" id="commercial">
    <h3 class="h-head" data-reveal>${esc(site.commercial.title)}</h3>
    <p data-reveal>${esc(site.commercial.text)}</p>
    <div class="link-row" data-reveal>
      <a href="/video-production-derbyshire/" class="btn btn-light">${esc(site.commercial.link_text)}</a>
      ${bizReel ? `<button type="button" class="btn btn-line" ${filmAttrs({ video: bizReel.video, title: 'Business showreel', poster: bizReel.poster })}>${playIcon(11)}Watch the showreel</button>` : ''}
      ${moreLink('video-production-derbyshire', 'Video production')}
    </div>
  </div>
</section>

${editBlock()}
<section class="photos" id="photos" aria-labelledby="photos-title">
  <h2 class="h-display" id="photos-title">In <em data-type>photographs</em><span class="sr">: wedding photography in Derbyshire</span></h2>
  ${stagger(galleryPhotos)}
</section>

<section class="about" id="about" aria-labelledby="about-title">
  <div class="about-side" data-reveal>
    <figure class="about-pic">${pic(site.about.image, site.about.image_alt, { sizes: '(max-width: 760px) 100vw, 40vw' })}</figure>
  </div>
  <div class="about-main">
    <h2 class="h-display about-title" id="about-title">${esc(site.about.title)} <em data-type>${esc(site.about.title_emphasis)}</em></h2>
    ${site.about.paragraphs.map((p) => `<p class="about-text" data-reveal>${esc(p)}</p>`).join('\n    ')}
    <dl class="about-facts" data-reveal>
      <div><dt>Who</dt><dd>Zuzia and Ben</dd></div>
      <div><dt>Experience</dt><dd>Ben since 2014, Zuzia since 2023</dd></div>
      <div><dt>Based in</dt><dd>${esc(c.town || 'Derbyshire')}, Derbyshire</dd></div>
      <div><dt>Married</dt><dd>March 2023</dd></div>
    </dl>
    <div class="about-record">
      <div data-reveal><h3>Venues we've worked at</h3><ul class="chips" role="list">${venues.filter((x) => x.worked).map((v) => `<li><a href="${venuePath(v.name)}">${esc(v.name)}</a></li>`).join('')}<li>Weddings in London</li>${venues.length ? '<li><a class="chip-more" href="/venues/">All venues</a></li>' : ''}</ul></div>
      <div data-reveal><h3>Where we work</h3><ul class="chips" role="list">${areaPages.length ? areaPages.map((a) => `<li><a href="/${esc(a.slug)}/">${esc(a.nav_label || a.h1)}</a></li>`).join('') : '<li>Belper and Derby</li><li>Matlock and Ashbourne</li><li>The Peak District</li>'}<li>The rest of the UK</li></ul></div>
    </div>
  </div>
</section>

${reviewsBlock()}
${pricingBlock(true)}
${bookingBlock()}
${faqs.length ? faqBlock(faqTitle, faqs) : ''}
${contactAndFooter()}` + dialogsAndScripts();

// ---------- landing pages ----------
function landing(p) {
  const url = pageUrl(p.slug);
  const pFilms = p.film_category ? films.filter((f) => f.category === p.film_category) : [];
  const pPhotos = p.photo_category ? photos.filter((x) => x.category === p.photo_category && x.image !== p.hero_image).slice(0, p.photo_limit || 9) : [];
  const isCommercial = p.film_category === 'commercial' || p.photo_category === 'commercial';
  const graph = [
    business,
    {
      '@type': 'WebPage', '@id': url, url, name: p.seo_title, description: p.seo_description,
      isPartOf: { '@id': SITE_URL + '/#website' }, about: { '@id': SITE_URL + '/#business' },
      primaryImageOfPage: abs(p.hero_image),
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL + '/' },
        { '@type': 'ListItem', position: 2, name: p.nav_label || p.h1, item: url },
      ],
    },
    {
      '@type': 'Service',
      name: p.h1,
      serviceType: p.eyebrow || p.nav_label,
      provider: { '@id': SITE_URL + '/#business' },
      areaServed: [c.town, 'Derbyshire', 'United Kingdom'].filter(Boolean),
      ...(p.show_pricing ? { offers: site.pricing.packages.map((x) => ({ '@type': 'Offer', name: 'Wedding ' + x.name, price: x.price.replace(/[^0-9.]/g, ''), priceCurrency: 'GBP' })) } : {}),
    },
    ...pFilms.map(videoSchema),
  ];
  if (p.faqs && p.faqs.length) graph.push(faqSchema(p.faqs));
  if ((p.kind || 'service') === 'area') { const svc = graph.find((g) => g['@type'] === 'Service'); if (svc) svc.areaServed = [p.nav_label, 'Derbyshire']; }
  if ((p.kind || 'service') === 'guide') graph.push({ '@type': 'Article', '@id': url + '#article', headline: p.h1, description: p.seo_description, image: abs(p.hero_image), author: { '@id': SITE_URL + '/#business' }, publisher: { '@id': SITE_URL + '/#business' }, datePublished: modified(p.slug), dateModified: modified(p.slug), mainEntityOfPage: url });
  const others = landingPages.filter((x) => x.slug !== p.slug);
  const enquiry = isCommercial ? 'Advert / promo film' : 'Wedding';

  return head({ title: p.seo_title, description: p.seo_description, url, image: p.hero_image, graph, preload: null, noRibbon: isCommercial })
  + topbar('/') + `
<main id="main">

<section class="phero" id="top" data-hero>
  <div class="phero-copy">
    <nav class="breadcrumb" aria-label="Breadcrumb" data-load style="--d:100ms"><a href="/">Home</a> <span aria-hidden="true">/</span> <span>${esc(p.nav_label || p.h1)}</span></nav>
    <h1 class="h-display${p.h1.length > 40 ? ' is-long' : ''}" data-load style="--d:180ms">${emLast(p.h1, 2, 'data-type-now')}</h1>
    ${p.intro && p.intro[0] ? `<p class="phero-lead" data-load style="--d:300ms">${esc(p.intro[0])}</p>` : ''}
    <a href="#contact" class="btn btn-accent" data-enquiry="${enquiry}" data-load style="--d:420ms">${isCommercial ? 'Get a quote' : 'Check your date'}</a>
  </div>
  <figure class="phero-pic" data-hero-pic>${pic(p.hero_image, p.hero_alt, { sizes: '(max-width: 760px) 100vw, 50vw', eager: true })}</figure>
</section>

${p.showreel ? `<section class="reel" aria-label="Showreel">
  <figure class="reel-frame" data-reveal>
    <video class="reel-video" controls playsinline preload="none" poster="${esc(p.showreel.poster)}" width="1920" height="1080">
      <source src="${esc(p.showreel.video)}" type="video/mp4">
    </video>
    ${p.showreel.caption ? `<figcaption>${esc(p.showreel.caption)}</figcaption>` : ''}
  </figure>
</section>` : ''}

<section class="story" aria-label="${esc(p.nav_label || p.h1)}">
  ${(p.intro || []).slice(1).map((x) => `<p class="story-lead" data-reveal>${esc(x)}</p>`).join('\n  ')}
  ${(p.sections || []).map((s) => `<div class="story-row">
    <h2 class="h-head" data-reveal>${esc(s.heading)}</h2>
    <p data-reveal>${esc(s.text)}</p>
  </div>`).join('\n  ')}
</section>

${p.services && p.services.length ? `<section class="svc" aria-labelledby="svc-title">
  <h2 class="h-display" id="svc-title">${emLast(p.services_title || 'What we make', 2)}</h2>
  <ul class="svc-grid" role="list">
    ${p.services.map((x) => `<li class="svc-item" data-reveal><h3 class="h-head">${esc(x.title)}</h3><p>${esc(x.text)}</p>${x.for ? `<p class="svc-for">${esc(x.for)}</p>` : ''}</li>`).join('\n    ')}
  </ul>
</section>` : ''}

${pFilms.length ? `<section class="films films--page" id="films" aria-labelledby="films-title">
  <div class="films-head"><h2 class="h-display" id="films-title">Our <em data-type>films</em><span class="sr">: ${esc((p.nav_label || '').toLowerCase())} in Derbyshire</span></h2></div>
  ${isCommercial ? filmIndex(pFilms) : chapters(pFilms.slice(0, 4))}
</section>` : ''}

${pFilms.length && !isCommercial ? editBlock() : ''}

${p.packages && p.packages.length ? `<section class="packs" id="packages" aria-labelledby="packs-title">
  <h2 class="h-display" id="packs-title">${emLast(p.packages_title || 'Ways to work with us', 2)}</h2>
  ${p.packages_intro ? `<p class="packs-intro" data-reveal>${esc(p.packages_intro)}</p>` : ''}
  <ol class="packs-grid" role="list">
    ${p.packages.map((x) => `<li class="pack${x.highlight ? ' is-hi' : ''}" data-reveal>
      ${x.highlight ? '<span class="pack-tag">Most asked for</span>' : ''}
      <h3 class="h-head">${esc(x.name)}</h3>
      <p class="pack-sum">${esc(x.summary)}</p>
      <ul class="pack-list">${(x.includes || []).map((i) => `<li>${esc(i)}</li>`).join('')}</ul>
      <a href="#contact" class="btn ${x.highlight ? 'btn-accent' : 'btn-line'}" data-need="${esc(x.need || '')}">Get a quote</a>
    </li>`).join('\n    ')}
  </ol>
</section>` : ''}

${p.process && p.process.length ? `<section class="booking booking--biz" aria-labelledby="process-title">
  <h2 class="h-display" id="process-title">${emLast(p.process_title || 'How it works', 2)}</h2>
  <ol class="steps">
    ${p.process.map((st) => `<li class="step" data-reveal><h3 class="h-head">${esc(st.title)}</h3><p>${esc(st.text)}</p></li>`).join('\n    ')}
  </ol>
</section>` : ''}

${pPhotos.length ? `<section class="photos" id="photos" aria-labelledby="photos-title">
  <h2 class="h-display" id="photos-title">In <em data-type>photographs</em><span class="sr">: ${isCommercial ? 'commercial and product photography' : 'wedding photography'} in Derbyshire</span></h2>
  ${stagger(pPhotos)}
</section>` : ''}

${reviewsBlock(isCommercial ? 'commercial' : 'all')}
${p.show_pricing ? pricingBlock(false) : ''}
${isCommercial ? '' : bookingBlock()}
${p.faqs && p.faqs.length ? faqBlock(`Questions about ${(p.nav_label || 'our work').toLowerCase()}`, p.faqs) : ''}

${(p.kind === 'area' && venuesIn(p.nav_label).length) ? `<section class="venue-guide venue-guide--area" aria-labelledby="near-title">
  <h2 class="h-display" id="near-title">Wedding venues near <em data-type>${esc(p.nav_label)}</em></h2>
  <ul class="venue-list" role="list">
    ${venuesIn(p.nav_label).map((x) => `<li data-reveal><a class="venue-item" href="${venuePath(x.name)}"><span class="venue-name">${esc(x.name)}${x.worked ? ' <span class="venue-tag">We\u2019ve worked here</span>' : ''}</span><span class="venue-meta">${esc(x.kind || '')}${x.town ? ` · ${esc(x.town)}` : ''}</span></a></li>`).join('\n    ')}
  </ul>
  <a class="venue-area-link" href="/venues/" data-reveal>All Derbyshire venues</a>
</section>` : ''}

${others.length ? `<section class="related related--grouped" aria-labelledby="related-title">
  <h2 class="h-head" id="related-title">More from <em>Zen Visuals</em></h2>
  <div class="related-groups">
    ${[['Services', servicePages], ['Where we work', areaPages], ['Guides', guidePages]].filter(([, l]) => l.some((o) => o.slug !== p.slug)).map(([label, l]) => `<div class="related-group"><h3>${label}</h3><div class="related-links">${l.filter((o) => o.slug !== p.slug).map((o) => `<a href="/${esc(o.slug)}/">${esc(o.nav_label || o.h1)}</a>`).join('')}</div></div>`).join('\n    ')}
  </div>
</section>` : ''}

${contactAndFooter(enquiry, isCommercial)}` + dialogsAndScripts();
}

// ---------- film pages: one page per film, with the film itself as the main content ----------
const paras = (t) => String(t || '').split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
const filmCards = (list) => `<ul class="film-cards" role="list">
    ${list.map((f) => `<li data-reveal><a class="film-card" href="${filmPath(f)}">
      <span class="film-card-pic">${pic(f.poster, '', { sizes: '(max-width: 760px) 100vw, 33vw' })}</span>
      <span class="film-card-name">${esc(f.title)}</span>
      <span class="film-card-meta">${kind(f)}${f.duration_seconds ? ` · ${minutes(f.duration_seconds)}` : ''}${f.venue ? ` · ${esc(f.venue)}` : ''}</span>
    </a></li>`).join('\n    ')}
  </ul>`;

function filmPage(f) {
  const url = SITE_URL + filmPath(f);
  const isCommercial = f.category === 'commercial';
  const parent = landingPages.find((p) => p.film_category === f.category && (isCommercial || /video/i.test(p.slug))) || landingPages.find((p) => p.film_category === f.category);
  const where = [f.venue, f.location].filter(Boolean).join(', ');
  const title = isCommercial ? `${f.title} | Commercial film by Zen Visuals` : `${f.title} | ${f.venue ? `Wedding film at ${f.venue}` : 'Derbyshire wedding film'} | Zen Visuals`;
  const base = (f.description || `${f.title}, filmed by Zen Visuals.`).replace(/\s+$/, '');
  const tail = isCommercial ? ' Watch the film, made by Zen Visuals in Derbyshire.' : ' Watch the full film by Derbyshire wedding videographers Zen Visuals.';
  const description = (base.length + tail.length <= 160 ? base + tail : base.length + 21 <= 160 ? base + ' Watch the full film.' : base).slice(0, 160);
  const related = [...films.filter((x) => x !== f && x.category === f.category), ...films.filter((x) => x !== f && x.category !== f.category)].slice(0, 3);
  const l = loopFor(f);
  const enquiry = isCommercial ? 'Advert / promo film' : 'Wedding';
  const crumbs = [{ name: 'Home', item: SITE_URL + '/' }, ...(parent ? [{ name: parent.nav_label || parent.h1, item: pageUrl(parent.slug) }] : []), { name: f.title, item: url }];
  const graph = [
    business,
    { '@type': 'WebPage', '@id': url, url, name: title, description, isPartOf: { '@id': SITE_URL + '/#website' }, primaryImageOfPage: abs(f.poster), mainEntity: { '@id': url + '#video' } },
    { '@type': 'BreadcrumbList', itemListElement: crumbs.map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: x.name, item: x.item })) },
    { ...videoSchema(f), '@id': url + '#video', url, embedUrl: url, ...(where ? { contentLocation: { '@type': 'Place', name: where } } : {}) },
  ];
  const story = paras(f.story);
  return head({ title, description, url, image: f.poster, graph, preload: null, ogType: 'video.other', video: f.video, noRibbon: isCommercial })
  + topbar('/') + `
<main id="main">

<section class="fhero" id="top" data-hero>
  <div class="fhero-media">${pic(f.poster, `Still from ${f.title}, ${kind(f).toLowerCase()}`, { sizes: '100vw', eager: true })}${l ? `<video class="fhero-loop" src="${l.desktop}" data-src-mobile="${l.mobile}" autoplay muted loop playsinline aria-hidden="true"></video>` : ''}</div>
  <div class="letterbox letterbox-top" aria-hidden="true"></div>
  <div class="fhero-copy">
    <nav class="breadcrumb" aria-label="Breadcrumb" data-load style="--d:200ms">${crumbs.map((x, i) => i < crumbs.length - 1 ? `<a href="${x.item.replace(SITE_URL, '') || '/'}">${esc(x.name)}</a> <span aria-hidden="true">/</span> ` : `<span>${esc(x.name)}</span>`).join('')}</nav>
    <p class="chapter-kicker" data-load style="--d:320ms">${kind(f)}${f.duration_seconds ? ` · ${minutes(f.duration_seconds)}` : ''}${where ? ` · ${f.venue ? `<a href="${venuePath(f.venue)}">${esc(f.venue)}</a>` : ''}${f.location ? `${f.venue ? ', ' : ''}${esc(f.location)}` : ''}` : ''}</p>
    <h1 class="chapter-title" data-load style="--d:420ms">${esc(f.title)}</h1>
    <div class="fhero-actions" data-load style="--d:560ms">
      <button type="button" class="btn btn-light" ${filmAttrs(f)}>${playIcon(11)}Play the film</button>
      <a href="#contact" class="btn btn-ghost" data-enquiry="${enquiry}">${isCommercial ? 'Get a quote' : 'Check your date'}</a>
    </div>
  </div>
  <div class="letterbox letterbox-bottom" aria-hidden="true"></div>
</section>

<section class="fstory" aria-labelledby="fstory-title">
  <h2 class="h-display" id="fstory-title">${isCommercial ? 'About the <em data-type>film</em>' : 'The <em data-type>day</em>'}</h2>
  <div class="fstory-text">
    ${(story.length ? story : [f.description || '']).map((x) => `<p data-reveal>${esc(x)}</p>`).join('\n    ')}
  </div>
</section>

<section class="fwatch" aria-label="Watch ${esc(f.title)}">
  <div class="fwatch-frame" data-reveal>
    <video controls preload="none" playsinline poster="${esc(webpOf(f.poster))}" src="${f.video}" title="${esc(f.title)}"></video>
  </div>
</section>

${isCommercial ? '' : editBlock()}
${reviewsBlock(isCommercial ? 'commercial' : 'all')}

<section class="related related--films" aria-labelledby="more-films">
  <h2 class="h-display" id="more-films">More <em data-type>films</em></h2>
  ${filmCards(related)}
  ${parent ? `<div class="related-links"><a href="/">Home</a><a href="/${esc(parent.slug)}/">${esc(parent.nav_label || parent.h1)}</a></div>` : ''}
</section>

${contactAndFooter(enquiry)}` + dialogsAndScripts();
}

// ---------- venue pages: switched on when a film has a venue ----------
function venuePage(v) {
  const url = SITE_URL + venuePath(v.name);
  const vFilms = films.filter((f) => f.venue && slugify(f.venue) === v.slug);
  const vPhotos = photos.filter((x) => x.venue && slugify(x.venue) === v.slug);
  const where = [v.name, v.town].filter(Boolean).join(', ');
  const areaPage = areaPages.find((a) => (a.nav_label || '').toLowerCase() === (v.area || '').toLowerCase());
  const nearby = venues.filter((x) => x.slug !== v.slug && x.area === v.area).slice(0, 6);
  const title = (`${v.name} Wedding Photographer & Videographer | Zen Visuals`.length <= 66 ? `${v.name} Wedding Photographer & Videographer | Zen Visuals` : `${v.name} Wedding Videographer | Zen Visuals`);
  const descFor = (w) => v.worked
    ? `Wedding photography and film at ${w} by Zuzia and Ben, who've worked there before. Whole day from ${offers.photo.price}, 5.0 on Google. Check your date.`
    : `Getting married at ${w}? Wedding photography and film by Zuzia and Ben from Belper. Whole day from ${offers.photo.price}, 5.0 on Google. Check your date.`;
  const description = descFor(where).length <= 160 ? descFor(where) : descFor(v.name);
  const image = (vFilms[0] || {}).poster || v.image || site.seo.share_image;
  const faqsV = [
    { question: `Have you photographed or filmed a wedding at ${v.name}?`, answer: v.worked ? `Yes. ${vFilms.length ? `We filmed ${vFilms.map((f) => f.title).join(' and ')} at ${v.name}` : `Ben has photographed and filmed weddings at ${v.name}`}, so we know the spaces and where the light falls through the day.` : `Possibly. Ben has photographed and filmed weddings at venues across Derbyshire for more than ten years, many of them while working for another studio, so there's a good chance he knows ${v.name}. If not, we're based in Belper and happy to visit beforehand so we know the spaces on the day.` },
    { question: `How much is a wedding photographer and videographer at ${v.name}?`, answer: `Wedding photography of your whole day is ${offers.photo.price}, a 3–6 minute wedding film is ${offers.film.price}, and both together are ${offers.both.price}, saving £${saving.toLocaleString('en-GB')}. The price is the same at every venue.` },
    { question: `Do you cover the whole day at ${v.name}?`, answer: `Yes. Every price covers your whole wedding day, from getting ready to the last dance, with no hourly packages.` },
  ];
  const graph = [
    business,
    { '@type': 'WebPage', '@id': url, url, name: title, description, isPartOf: { '@id': SITE_URL + '/#website' }, about: { '@type': 'Place', name: v.name, address: { '@type': 'PostalAddress', addressLocality: v.town || '', addressRegion: 'Derbyshire', addressCountry: 'GB' } } },
    { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL + '/' }, { '@type': 'ListItem', position: 2, name: 'Wedding venues', item: SITE_URL + '/venues/' }, { '@type': 'ListItem', position: 3, name: v.name, item: url }] },
    { '@type': 'Service', name: `Wedding photography and videography at ${v.name}`, serviceType: 'Wedding photography and videography', provider: { '@id': SITE_URL + '/#business' }, areaServed: { '@type': 'Place', name: where } },
    faqSchema(faqsV),
    ...vFilms.map((f) => ({ ...videoSchema(f), url: SITE_URL + filmPath(f) })),
  ];
  return head({ title, description, url, image, graph, preload: null })
  + topbar('/') + `
<main id="main">
<section class="phero" id="top" data-hero>
  <div class="phero-copy">
    <nav class="breadcrumb" aria-label="Breadcrumb" data-load style="--d:100ms"><a href="/">Home</a> <span aria-hidden="true">/</span> <a href="/venues/">Venues</a> <span aria-hidden="true">/</span> <span>${esc(v.name)}</span></nav>
    <h1 class="h-display${v.name.length > 18 ? ' is-long' : ''}" data-load style="--d:180ms">${esc(v.name)} wedding photographer <em data-type-now>and videographer</em></h1>
    <p class="phero-lead" data-load style="--d:300ms">${v.worked ? `We've photographed and filmed weddings at ${esc(v.name)}, and we'd love to do yours.` : `Getting married at ${esc(v.name)}? We're Zuzia and Ben, wedding photographers and videographers from Belper, and we cover ${esc(v.town || 'Derbyshire')}.`} One price covers your whole day, from ${esc(offers.photo.price)}.</p>
    <a href="#contact" class="btn btn-accent" data-enquiry="Wedding" data-load style="--d:420ms">Check your date</a>
  </div>
  <figure class="phero-pic" data-hero-pic>${pic(image, vFilms[0] ? `Still from ${vFilms[0].title}` : 'Wedding photograph by Zen Visuals', { sizes: '(max-width: 760px) 100vw, 50vw', eager: true })}</figure>
</section>

<section class="story" aria-label="About ${esc(v.name)}">
  ${v.summary ? `<div class="story-row"><h2 class="h-head" data-reveal>About <em>${esc(v.name)}</em></h2><p data-reveal>${esc(v.summary)}</p></div>` : ''}
  ${v.film ? `<div class="story-row"><h2 class="h-head" data-reveal>Photographing and filming at ${esc(v.name)}</h2><p data-reveal>${esc(v.film)}</p></div>` : ''}
  <div class="story-row"><h2 class="h-head" data-reveal>What you get</h2><p data-reveal>Wedding photography of your whole day is ${esc(offers.photo.price)}. A 3–6 minute wedding film is ${esc(offers.film.price)}. Both together are ${esc(offers.both.price)}, saving £${saving.toLocaleString('en-GB')}. Your photographs and film are ready within 3 to 6 weeks, and half of the price secures your date.</p></div>
</section>

${vFilms.length ? `<section class="films films--page" id="films" aria-labelledby="films-title">
  <div class="films-head"><h2 class="h-display" id="films-title">Films at <em data-type>${esc(v.name)}</em></h2></div>
  ${chapters(vFilms.slice(0, 4))}
</section>` : `<section class="films films--page" id="films" aria-labelledby="films-title">
  <div class="films-head"><h2 class="h-display" id="films-title">Our <em data-type>films</em></h2><p data-reveal>A few of the weddings we've filmed across Derbyshire.</p></div>
  ${chapters(films.filter((f) => f.category === 'wedding').slice(0, 3))}
</section>`}
${vPhotos.length ? `<section class="photos" id="photos" aria-labelledby="photos-title"><h2 class="h-display" id="photos-title">In <em>photographs</em></h2>${stagger(vPhotos)}</section>` : ''}
${reviewsBlock('wedding')}
${pricingBlock(false)}
${faqBlock(`Questions about ${v.name}`, faqsV)}
<section class="related related--grouped" aria-labelledby="related-title">
  <h2 class="h-head" id="related-title">Nearby <em>venues</em></h2>
  <div class="related-groups">
    ${nearby.length ? `<div class="related-group"><h3>Also ${v.area === 'Peak District' ? 'in the Peak District' : `near ${esc(v.area || 'here')}`}</h3><div class="related-links">${nearby.map((x) => `<a href="${venuePath(x.name)}">${esc(x.name)}</a>`).join('')}</div></div>` : ''}
    <div class="related-group"><h3>More</h3><div class="related-links"><a href="/venues/">All Derbyshire venues</a>${areaPage ? `<a href="/${esc(areaPage.slug)}/">Weddings in ${esc(areaPage.nav_label)}</a>` : ''}<a href="/wedding-photographer-videographer-prices-derbyshire/">Prices</a></div></div>
  </div>
</section>
${contactAndFooter('Wedding')}` + dialogsAndScripts();
}

// ---------- venues guide: every venue in one place ----------
function venuesHub() {
  const url = SITE_URL + '/venues/';
  const title = 'Derbyshire Wedding Venues Guide (2026) | Zen Visuals';
  const description = `${venues.length} Derbyshire wedding venues near Belper, Derby, Matlock, Ashbourne and the Peak District, from mills to country houses, by local photographers.`.slice(0, 160);
  const order = ['Belper', 'Derby', 'Matlock', 'Ashbourne', 'Peak District', 'Chesterfield'];
  const groups = [...order, ...new Set(venues.map((x) => x.area).filter((a) => a && !order.includes(a)))].map((a) => [a, venuesIn(a)]).filter(([, l]) => l.length);
  const graph = [
    business,
    { '@type': ['WebPage', 'CollectionPage'], '@id': url, url, name: title, description, isPartOf: { '@id': SITE_URL + '/#website' } },
    { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL + '/' }, { '@type': 'ListItem', position: 2, name: 'Wedding venues', item: url }] },
    { '@type': 'ItemList', name: 'Derbyshire wedding venues', itemListElement: venues.map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: x.name, url: SITE_URL + venuePath(x.name) })) },
  ];
  return head({ title, description, url, image: '/media/photos/gazebo-sunset.jpg', graph, preload: null })
  + topbar('/') + `
<main id="main">
<section class="phero" id="top" data-hero>
  <div class="phero-copy">
    <nav class="breadcrumb" aria-label="Breadcrumb" data-load style="--d:100ms"><a href="/">Home</a> <span aria-hidden="true">/</span> <span>Venues</span></nav>
    <h1 class="h-display" data-load style="--d:180ms">Derbyshire wedding <em data-type-now>venues</em></h1>
    <p class="phero-lead" data-load style="--d:300ms">A local guide to wedding venues near us in Belper, from Derwent Valley mills to Peak District country houses. Whichever you choose, we photograph and film the whole day for one price, from ${esc(offers.photo.price)}.</p>
    <a href="#contact" class="btn btn-accent" data-enquiry="Wedding" data-load style="--d:420ms">Check your date</a>
  </div>
  <figure class="phero-pic" data-hero-pic>${pic('/media/photos/gazebo-sunset.jpg', 'Couple silhouetted inside a white gazebo at sunset', { sizes: '(max-width: 760px) 100vw, 50vw', eager: true })}</figure>
</section>
<section class="venue-guide" aria-label="Venues by area">
  ${groups.map(([a, l]) => { const ap = areaPages.find((x) => (x.nav_label || '').toLowerCase() === a.toLowerCase()); return `<div class="venue-area">
    <h2 class="h-head" data-reveal>${a === 'Peak District' ? 'The Peak <em>District</em>' : `Around <em>${esc(a)}</em>`}</h2>
    <ul class="venue-list" role="list">
      ${l.map((x) => `<li data-reveal><a class="venue-item" href="${venuePath(x.name)}"><span class="venue-name">${esc(x.name)}${x.worked ? ' <span class="venue-tag">We\u2019ve worked here</span>' : ''}</span><span class="venue-meta">${esc(x.kind || '')}${x.town ? ` · ${esc(x.town)}` : ''}</span><span class="venue-sum">${esc((x.summary || '').split('. ')[0].replace(/\.$/, ''))}.</span></a></li>`).join('\n      ')}
    </ul>
    ${ap ? `<a class="venue-area-link" href="/${esc(ap.slug)}/" data-reveal>Wedding photography and film in ${esc(ap.nav_label)}</a>` : ''}
  </div>`; }).join('\n  ')}
  <p class="venue-note" data-reveal>Venue details come from the venues' own descriptions and local guides, and can change, so always check with the venue directly. Getting married somewhere not listed? We cover the whole of Derbyshire and beyond.</p>
</section>
${reviewsBlock('wedding')}
${pricingBlock(false)}
${contactAndFooter('Wedding')}` + dialogsAndScripts();
}

// ---------- simple pages ----------
const simplePage = (title, heading, text) => `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | Zen Visuals</title><meta name="robots" content="noindex">
<link rel="icon" href="/media/brand/favicon.svg" type="image/svg+xml">
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Geist:wght@400..600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/styles.css"></head>
<body class="simple-page"><main class="simple">
${toned(logo('simple-logo', 'Zen Visuals'), 'simple-tone')}
<h1 class="h-display">${esc(heading)}</h1><p>${esc(text)}</p>
<a href="/" class="btn btn-accent">Back to the site</a>
</main></body></html>`;
const thanks = simplePage('Thank you', 'Thank you.', c.thank_you);
const notFound = simplePage('Page not found', 'Page not found.', 'That page doesn\'t exist, but our films and photos do.');

// ---------- sitemap (pages, images and videos) ----------
const imgTags = (list) => list.map((src) => `<image:image><image:loc>${esc(abs(src))}</image:loc></image:image>`).join('');
const vidTags = (list) => list.filter((f) => f.video).map((f) => `<video:video><video:thumbnail_loc>${esc(abs(f.poster))}</video:thumbnail_loc><video:title>${esc(f.title)}</video:title><video:description>${esc(f.description || f.title)}</video:description><video:content_loc>${esc(abs(f.video))}</video:content_loc>${f.duration_seconds ? `<video:duration>${Math.round(f.duration_seconds)}</video:duration>` : ''}<video:publication_date>${esc(f.date_added || '2026-10-19')}</video:publication_date></video:video>`).join('');
const sitemapEntries = [
  `<url><loc>${SITE_URL}/</loc><lastmod>${TODAY}</lastmod>${imgTags(photos.map((p) => p.image))}${vidTags(films)}</url>`,
  ...films.map((f) => `<url><loc>${SITE_URL}${filmPath(f)}</loc><lastmod>${TODAY}</lastmod>${imgTags([f.poster])}${vidTags([f])}</url>`),
  ...(venues.length ? [`<url><loc>${SITE_URL}/venues/</loc><lastmod>${TODAY}</lastmod></url>`] : []),
  ...venues.map((v) => `<url><loc>${SITE_URL}${venuePath(v.name)}</loc><lastmod>${TODAY}</lastmod>${v.image ? imgTags([v.image]) : ''}</url>`),
  ...landingPages.map((p) => {
    const pPhotos = p.photo_category ? photos.filter((x) => x.category === p.photo_category).slice(0, p.photo_limit || 9) : [];
    const pFilms = p.film_category ? films.filter((f) => f.category === p.film_category) : [];
    return `<url><loc>${pageUrl(p.slug)}</loc><lastmod>${modified(p.slug)}</lastmod>${imgTags([p.hero_image, ...pPhotos.map((x) => x.image)])}${vidTags(pFilms)}</url>`;
  }),
];
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
${sitemapEntries.join('\n')}
</urlset>
`;

// ---------- llms.txt (a plain summary for AI search tools) ----------
const llms = `# Zen Visuals

> Wedding and commercial photography and film by Zuzia and Ben, based in ${c.town || 'Derbyshire'}, Derbyshire, UK, working across the UK.

## Key facts
- Wedding photography: ${site.pricing.packages.find((p) => /photo/i.test(p.name) && !/film/i.test(p.name))?.price || ''} for the whole day
- Wedding film: ${site.pricing.packages.find((p) => p.name === 'Film')?.price || ''} for the whole day
- Photography and film together: ${site.pricing.packages.find((p) => /\+/.test(p.name))?.price || ''}
- One price for the whole day, no hourly packages
- Ben has worked as a photographer and videographer since 2014; Zuzia joined in 2023
${faqs.map((f) => `- ${f.question} ${f.answer}`).join('\n')}
- Rating: ${site.reviews.rating_text}
- Contact: ${c.phone}, ${c.email}${c.email_2 ? `, ${c.email_2}` : ''}

## Pages
- [Home](${SITE_URL}/): films, photographs, pricing, reviews and enquiries
${landingPages.map((p) => `- [${p.h1}](${pageUrl(p.slug)}): ${p.seo_description}`).join('\n')}

## Wedding venues we cover
${venues.map((v) => `- [${v.name}](${SITE_URL}${venuePath(v.name)}) (${v.town || v.area || 'Derbyshire'})${v.worked ? ': we have worked here' : ''}`).join('\n')}

## Films
${films.map((f) => `- [${f.title}](${SITE_URL}${filmPath(f)}) (${f.category}${f.venue ? `, ${f.venue}` : ''}): ${f.description || ''}`).join('\n')}
`;

// ---------- write ----------
rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'assets'), { recursive: true });
mkdirSync(join(OUT, 'thank-you'), { recursive: true });
cpSync(join(ROOT, 'media'), join(OUT, 'media'), { recursive: true });
// Files that must sit at the root of the site as they are (e.g. Google Search Console verification).
if (existsSync(join(ROOT, 'public'))) cpSync(join(ROOT, 'public'), OUT, { recursive: true });
cpSync(join(ROOT, 'src', 'styles.css'), join(OUT, 'assets', 'styles.css')); // still used by the small system pages
cpSync(join(ROOT, 'src', 'main.js'), join(OUT, 'assets', 'main.js'));
writeFileSync(join(OUT, 'index.html'), home);
for (const p of landingPages) {
  mkdirSync(join(OUT, p.slug), { recursive: true });
  writeFileSync(join(OUT, p.slug, 'index.html'), landing(p));
}
for (const f of films) {
  mkdirSync(join(OUT, 'films', filmSlug(f)), { recursive: true });
  writeFileSync(join(OUT, 'films', filmSlug(f), 'index.html'), filmPage(f));
}
if (venues.length) { mkdirSync(join(OUT, 'venues'), { recursive: true }); writeFileSync(join(OUT, 'venues', 'index.html'), venuesHub()); }
for (const v of venues) {
  mkdirSync(join(OUT, 'venues', v.slug), { recursive: true });
  writeFileSync(join(OUT, 'venues', v.slug, 'index.html'), venuePage(v));
}
writeFileSync(join(OUT, 'thank-you', 'index.html'), thanks);
writeFileSync(join(OUT, '404.html'), notFound);
writeFileSync(join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`);
writeFileSync(join(OUT, 'sitemap.xml'), sitemap);
writeFileSync(join(OUT, 'llms.txt'), llms);
console.log(`Built home + ${landingPages.length} pages, ${films.length} films, ${photos.length} photos, ${reviews.length} reviews -> dist/`);
