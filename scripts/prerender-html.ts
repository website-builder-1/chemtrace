// Pure HTML assembly for the build-time pages (see scripts/prerender.tsx).
// The built index.html is the template: its generic head tags are replaced by the
// page's own, so each file carries exactly one title, description and share image.

/** Head tags a page sets for itself; the template's copies are removed before the page's are added. */
const PAGE_OWNED_TAGS = [
  /<title>[\s\S]*?<\/title>\s*/g,
  /<meta\s+name="(?:description|robots|keywords|twitter:(?:card|title|description|image|image:alt))"[^>]*>\s*/g,
  /<meta\s+property="og:(?:title|description|url|image|image:width|image:height|image:alt)"[^>]*>\s*/g,
  /<link\s+rel="canonical"[^>]*>\s*/g,
];

const ROOT = /<div id="root"[^>]*>[\s\S]*?<\/div>(?=\s*<script)/;

export type PageParts = {
  /** Path the body was rendered for, or null for a page that keeps an empty body (sign-in and staff pages). */
  path: string | null;
  /** The page's own head tags, as HTML. */
  head: string;
  /** The page's rendered body, as HTML. */
  body: string;
};

export function composePage(template: string, { path, head, body }: PageParts): string {
  if (!ROOT.test(template)) throw new Error('template has no #root element followed by a script');
  let html = template;
  for (const tag of PAGE_OWNED_TAGS) html = html.replace(tag, '');
  html = html.replace('</head>', `${head}\n</head>`);
  const root = path === null ? '<div id="root"></div>' : `<div id="root" data-prerendered="${path}">${body}</div>`;
  return html.replace(ROOT, () => root);
}

/** File the host would serve for a path: `/` is index.html, `/team` is team/index.html. */
export const fileFor = (path: string) => (path === '/' ? 'index.html' : `${path.replace(/^\//, '')}/index.html`);

/** Visible text of an HTML document, for checking that a built page really has content. */
export function visibleText(html: string): string {
  const body = html.slice(html.indexOf('<body'));
  return body
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
