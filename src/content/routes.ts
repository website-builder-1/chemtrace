// The one list of which addresses are public and which need sign-in.
// App head tags, the sitemap, the build-time page HTML and the SEO tests all read it.
export const SITE_URL = 'https://chemtraceit.com';

/** Pages a visitor without an account is meant to land on. Listed in the sitemap and built as real HTML. */
export const PUBLIC_PATHS = ['/', '/team', '/request-access', '/terms', '/privacy'] as const;
export type PublicPath = (typeof PUBLIC_PATHS)[number];

/** Share image (1200x630) for each public page, served by the site itself. */
export const SHARE_IMAGES: Record<PublicPath, { file: string; alt: string }> = {
  '/': { file: '/og/home.png', alt: 'Chemtraceit: compare synthesis routes by chemistry, cost, supply and risk' },
  '/team': { file: '/og/team.png', alt: 'Chemtraceit: the team' },
  '/request-access': { file: '/og/request-access.png', alt: 'Chemtraceit: request access' },
  '/terms': { file: '/og/terms.png', alt: 'Chemtraceit: Terms of Use and Confidentiality Agreement' },
  '/privacy': { file: '/og/privacy.png', alt: 'Chemtraceit: privacy notice' },
};

/** Sign-in, tool and staff pages: never in the sitemap, always noindex. Staff pages carry no title of their own. */
export const PRIVATE_ROUTES: { path: string; title?: string }[] = [
  { path: '/app', title: 'Synthesis tool' },
  { path: '/research', title: 'Ask a chemistry question' },
  { path: '/welcome', title: 'Account setup' },
  { path: '/benchmark' },
  { path: '/admin' },
  { path: '/admin/benchmark' },
  { path: '/moderator' },
  { path: '/auth', title: 'Client sign in' },
];
