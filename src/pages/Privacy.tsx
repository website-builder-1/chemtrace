import { Link } from 'react-router-dom';
import { PageMeta } from '@/components/site/PageMeta';
import { SiteHeader, SiteFooter } from '@/components/site/SiteChrome';
import { CompanyDetails } from '@/components/site/CompanyDetails';
import { CookieSettingsLink } from '@/components/site/CookieConsent';
import { TERMS_EFFECTIVE, TERMS_SECTIONS } from '@/content/terms';

const sub = 'font-semibold pt-2';
const list = 'list-disc pl-5 space-y-2';
const privacySection = TERMS_SECTIONS.find((section) => section.heading === '9. Data protection and privacy');

export default function Privacy() {
  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'hsl(var(--ct-paper))' }}>
      <PageMeta
        title="Privacy notice | Chemtraceit"
        description="How Chemtraceit handles account, saved-run, usage and visitor data."
        path="/privacy"
      />
      <SiteHeader />
      <main className="flex-1 w-full max-w-3xl mx-auto px-5 py-12 sm:py-16">
        <div className="font-mono-data text-xs uppercase tracking-[0.2em]" style={{ color: 'hsl(var(--ct-teal))' }}>Your data</div>
        <h1 className="font-serif-display text-3xl sm:text-4xl mt-3" style={{ color: 'hsl(var(--ct-ink))' }}>Privacy notice</h1>
        <p className="font-mono-data text-xs mt-3" style={{ color: 'hsl(var(--ct-muted))' }}>Effective {TERMS_EFFECTIVE}</p>
        <div className="mt-6"><CompanyDetails /></div>
        <div className="mt-10 space-y-9 font-body text-sm sm:text-base leading-relaxed" style={{ color: 'hsl(var(--ct-ink))' }}>
          <section>
            <h2 className="font-serif-display text-xl sm:text-2xl font-normal mb-3">App data and storage</h2>
            <div className="space-y-3">
              <p>Chemtraceit collects account details, including your name, email address, organisation and role, together with sign-in activity and a record of your acceptance of the Agreement.</p>
              <p>When you use the platform, it stores your searches and questions, saved synthesis runs and research answers, feedback, and usage records used to operate and secure the service.</p>
              <p>If you ask for access through our <Link to="/request-access" className="underline" style={{ color: 'hsl(var(--ct-teal))' }}>request access</Link> form, we store the name, work email, company and intended use you give us. We use them only to review the request, and we do not add you to a mailing list.</p>
              <p>These app records are stored in Chemtraceit's Lovable Cloud database. Lovable Cloud also provides the sign-in service. Contact <a href="mailto:admin@chemtraceit.com" className="underline" style={{ color: 'hsl(var(--ct-teal))' }}>admin@chemtraceit.com</a> with questions or requests about your data.</p>
            </div>
          </section>

          {privacySection && (
            <section>
              <h2 className="font-serif-display text-xl sm:text-2xl font-normal mb-3">{privacySection.heading}</h2>
              <div className="space-y-3">
                {privacySection.body.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
              </div>
            </section>
          )}

          <section id="cookies">
            <h2 className="font-serif-display text-xl sm:text-2xl font-normal mb-3">Cookies and analytics</h2>
            <div className="space-y-3">
              <p>On your first visit we ask whether you accept analytics. Strictly necessary items are always on. Your choice is saved in your browser for 6 months after you reject and 12 months after you accept, and you can change it at any time in <CookieSettingsLink className="underline" style={{ color: 'hsl(var(--ct-teal))' }} />.</p>

              <h3 className={sub}>Strictly necessary, always on</h3>
              <ul className={list}>
                <li><strong>Lovable (hosting).</strong> Our hosting provider sets one strictly necessary cookie. It makes sure every page you load comes from the same version of the site. It holds no information about you and expires within 7 days.</li>
                <li><strong>Cloudflare (network security).</strong> The network our site is served through sets one cookie that helps tell people from automated traffic. Its contents are encrypted and can be read only by Cloudflare, and it expires after 30 minutes without activity.</li>
                <li><strong>Lovable Cloud (sign-in).</strong> After you sign in, your session is kept in your browser's storage so that you stay signed in. It is removed when you sign out. Nothing is stored for sign-in before then.</li>
                <li><strong>Chemtraceit (your cookie choice).</strong> Your answer to the cookie question is kept in your browser's storage so that we do not ask on every page.</li>
              </ul>

              <h3 className={sub}>Analytics, only after you accept</h3>
              <ul className={list}>
                <li><strong>Lovable (analytics).</strong> We ask every visitor first, and we record which buttons and links you click only after you accept. If your browser sends a Global Privacy Control signal, we never record them. This helps us improve the site.</li>
              </ul>

              <h3 className={sub}>Loaded on every visit, not controlled by the cookie choice</h3>
              <ul className={list}>
                <li><strong>Lovable (visit statistics).</strong> We count basic visit statistics for every visitor, whatever you choose on our cookie banner: pages visited, time on page, page speed and errors. This uses no cookies and doesn't identify you. Lovable's analytics script is added to every public page by our hosting platform and loads before you choose; we cannot hold it back from inside the site. It records the pages visited, where visitors came from, their country, browser, operating system and device type, how long they stay, how fast pages load, and errors. Lovable's analytics uses no cookies, stores nothing on the visitor's device, doesn't keep IP addresses and doesn't identify visitors. Lovable collects this data for us. <a href="https://lovable.dev/privacy" target="_blank" rel="noreferrer" className="underline" style={{ color: 'hsl(var(--ct-teal))' }}>Lovable's privacy policy</a> explains how it handles it. Detailed data is kept for 90 days and daily summaries for a year.</li>
                <li><strong>Google Fonts (typefaces).</strong> The site's fonts are loaded from Google before you choose. Your browser's request gives Google your IP address, the address of the page you are on and your browser and operating system details. Google Fonts sets no cookies. <a href="https://developers.google.com/fonts/faq/privacy" target="_blank" rel="noreferrer" className="underline" style={{ color: 'hsl(var(--ct-teal))' }}>Google's font privacy page</a> explains how it handles this.</li>
              </ul>

              <h3 className={sub}>Inside the tool, after you sign in</h3>
              <ul className={list}>
                <li><strong>Lovable Cloud.</strong> Provides sign-in and the database that stores your account and saved work.</li>
                <li><strong>PubChem, the NCI resolver and Crossref.</strong> Chemistry and literature lookups are sent to these services, which receive the lookup request.</li>
              </ul>

              <p>We use no advertising cookies or advertising trackers.</p>
            </div>
          </section>

          <p className="font-body text-sm" style={{ color: 'hsl(var(--ct-muted))' }}>
            Also read our <Link to="/terms" className="underline" style={{ color: 'hsl(var(--ct-teal))' }}>Terms of Use and Confidentiality Agreement</Link>.
          </p>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
