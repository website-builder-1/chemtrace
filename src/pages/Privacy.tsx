import { Link } from 'react-router-dom';
import { PageMeta } from '@/components/site/PageMeta';
import { SiteHeader, SiteFooter } from '@/components/site/SiteChrome';
import { CompanyDetails } from '@/components/site/CompanyDetails';
import { TERMS_EFFECTIVE, TERMS_SECTIONS } from '@/content/terms';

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

          <section>
            <h2 className="font-serif-display text-xl sm:text-2xl font-normal mb-3">Visitor analytics</h2>
            <div className="space-y-3">
              <p>We record clicks and other actions for every visitor, unless your browser sends a Global Privacy Control signal.</p>
              <p>We count basic visit statistics for every visitor: pages visited, time on page, page speed and errors. This uses no cookies and doesn't identify you.</p>
              <p>Lovable's analytics records the pages visited, where visitors came from, their country, browser, operating system and device type, how long they stay, how fast pages load, errors, and which buttons and links they click.</p>
              <p>Lovable's analytics uses no cookies, stores nothing on the visitor's device, doesn't keep IP addresses and doesn't identify visitors. Lovable collects this data for us. <a href="https://lovable.dev/privacy" target="_blank" rel="noreferrer" className="underline" style={{ color: 'hsl(var(--ct-teal))' }}>Lovable's privacy policy</a> explains how it handles it.</p>
              <p>Detailed data is kept for 90 days and daily summaries for a year.</p>
            </div>
          </section>

          <section>
            <h2 className="font-serif-display text-xl sm:text-2xl font-normal mb-3">Hosting and external services</h2>
            <div className="space-y-3">
              <p>Our hosting provider sets one strictly necessary cookie. It makes sure every page you load comes from the same version of the site. It holds no information about you and expires within 7 days.</p>
              <p>Lovable Cloud provides sign-in and database storage for the app. Chemistry and literature lookups use PubChem, the NCI resolver and Crossref, which receive the lookup request. Google Fonts supplies the site's fonts, so your browser requests font files from Google.</p>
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
