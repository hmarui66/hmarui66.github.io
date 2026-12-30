import { visit } from 'unist-util-visit';

// Build-time OGP link cards.
//
// A paragraph that contains only a single external link
// (e.g. a bare publisher URL pasted on its own line in a post)
// is replaced with a thumbnail card built from the target page's
// Open Graph metadata (og:title / og:description / og:image).
//
// - Runs at build time, so no client-side JavaScript is needed.
// - If the page cannot be fetched or has no usable metadata,
//   the original link is left untouched.
// - Links to the site itself are never turned into cards.
//
// Usage in astro.config.mjs:
//   import { rehypeLinkCard } from './src/utils/rehype-link-card.mjs';
//   markdown: {
//     rehypePlugins: [[rehypeLinkCard, { site: 'https://hmarui66.github.io' }]],
//   }

const FETCH_TIMEOUT_MS = 20000;
const USER_AGENT =
  'Mozilla/5.0 (compatible; hmarui66-blog-link-card/1.0; +https://hmarui66.github.io/)';

const cache = new Map();

function getAttr(tag, name) {
  const match = tag.match(new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, 'i'));
  return match ? match[1] : null;
}

function getMeta(html, key) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const prop = getAttr(tag, 'property') || getAttr(tag, 'name');
    if (prop && prop.toLowerCase() === key.toLowerCase()) {
      return getAttr(tag, 'content');
    }
  }
  return null;
}

function decodeEntities(value) {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code) =>
      String.fromCodePoint(parseInt(code, 16)),
    )
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function resolveUrl(value, base) {
  if (!value) return null;
  try {
    return new URL(value, base).toString();
  } catch {
    return null;
  }
}

async function fetchOgp(url) {
  if (cache.has(url)) return cache.get(url);

  const promise = (async () => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          redirect: 'follow',
          headers: {
            'user-agent': USER_AGENT,
            accept: 'text/html,application/xhtml+xml',
          },
        });
        if (!res.ok) {
          console.error(`[link-card] ${url} -> HTTP ${res.status}`);
          return null;
        }
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('text/html')) {
          console.error(`[link-card] ${url} -> non-HTML ${contentType}`);
          return null;
        }
        const html = await res.text();

        const title =
          getMeta(html, 'og:title') ||
          (html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] ||
          null;
        const description =
          getMeta(html, 'og:description') ||
          getMeta(html, 'description') ||
          null;
        const image = resolveUrl(getMeta(html, 'og:image'), url);

        const parsed = {
          title: title ? decodeEntities(title.trim()) : null,
          description: description
            ? decodeEntities(description.trim())
            : null,
          image,
        };
        if (!parsed.title && !parsed.image) {
          console.error(
            `[link-card] ${url} -> no title/image (final url ${res.url}, ${html.length} bytes)`,
          );
        }
        return parsed;
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      console.error(`[link-card] ${url} -> fetch error: ${err}`);
      return null;
    }
  })();

  cache.set(url, promise);
  return promise;
}

function el(tagName, properties, children) {
  return {
    type: 'element',
    tagName,
    properties: properties || {},
    children: children || [],
  };
}

function text(value) {
  return { type: 'text', value };
}

function buildCardNode(href, ogp) {
  const hostname = new URL(href).hostname;
  const bodyChildren = [];
  if (ogp.title) {
    bodyChildren.push(
      el('div', { className: ['link-card-title'] }, [text(ogp.title)]),
    );
  }
  if (ogp.description) {
    bodyChildren.push(
      el('div', { className: ['link-card-description'] }, [
        text(ogp.description),
      ]),
    );
  }
  bodyChildren.push(
    el('div', { className: ['link-card-url'] }, [text(hostname)]),
  );

  const linkChildren = [
    el('div', { className: ['link-card-body'] }, bodyChildren),
  ];
  const classes = ['link-card'];
  if (ogp.image) {
    linkChildren.push(
      el('div', { className: ['link-card-thumbnail'] }, [
        el('img', { src: ogp.image, alt: '', loading: 'lazy' }, []),
      ]),
    );
  } else {
    classes.push('link-card--no-image');
  }

  return el('div', { className: classes }, [
    el(
      'a',
      {
        className: ['link-card-link'],
        href,
        target: '_blank',
        rel: ['noopener', 'noreferrer'],
      },
      linkChildren,
    ),
  ]);
}

export function rehypeLinkCard(options = {}) {
  const siteOrigin = options.site ? new URL(options.site).origin : null;

  return async (tree) => {
    const targets = [];
    visit(tree, (node, index, parent) => {
      if (!parent || parent.type !== 'root') return;
      if (node.type !== 'element' || node.tagName !== 'p') return;
      const children = (node.children || []).filter(
        (child) => !(child.type === 'text' && child.value.trim() === ''),
      );
      if (children.length !== 1) return;
      const [child] = children;
      if (child.type !== 'element' || child.tagName !== 'a') return;
      const href = child.properties && child.properties.href;
      if (typeof href !== 'string' || !/^https?:\/\//.test(href)) return;
      if (siteOrigin) {
        try {
          if (new URL(href).origin === siteOrigin) return;
        } catch {
          return;
        }
      }
      targets.push({ index, parent, href });
    });

    if (targets.length === 0) return;

    const results = await Promise.all(
      targets.map((target) => fetchOgp(target.href)),
    );

    // Replace from the end so earlier indexes stay valid.
    for (let i = targets.length - 1; i >= 0; i--) {
      const ogp = results[i];
      if (!ogp || (!ogp.title && !ogp.image)) continue;
      const { index, parent, href } = targets[i];
      parent.children[index] = buildCardNode(href, ogp);
    }
  };
}
