import { PageMeta } from '@/components/site/PageMeta';
import { SiteHeader, SiteFooter } from '@/components/site/SiteChrome';
import { CompanyDetails } from '@/components/site/CompanyDetails';
import { TERMS_EFFECTIVE, TERMS_INTRO, TERMS_SECTIONS, TERMS_TITLE, TERMS_VERSION } from '@/content/terms';

export default function Terms() {
  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'hsl(var(--ct-paper))' }}>
      <PageMeta
        title={`${TERMS_TITLE} | Chemtraceit`}
        description={`${TERMS_TITLE}, effective ${TERMS_EFFECTIVE}.`}
        path="/terms"
      />
      <SiteHeader />
      <main className="flex-1 w-full max-w-3xl mx-auto px-5 py-12 sm:py-16">
        <div className="font-mono-data text-xs uppercase tracking-[0.2em]" style={{ color: 'hsl(var(--ct-teal))' }}>Legal</div>
        <h1 className="font-serif-display text-3xl sm:text-4xl mt-3" style={{ color: 'hsl(var(--ct-ink))' }}>{TERMS_TITLE}</h1>
        <p className="font-mono-data text-xs mt-3" style={{ color: 'hsl(var(--ct-muted))' }}>Version {TERMS_VERSION} · effective {TERMS_EFFECTIVE}</p>
        <div className="mt-6"><CompanyDetails /></div>
        <div className="mt-10 space-y-9 font-body text-sm sm:text-base leading-relaxed" style={{ color: 'hsl(var(--ct-ink))' }}>
          <p>{TERMS_INTRO}</p>
          {TERMS_SECTIONS.map((section) => (
            <section key={section.heading}>
              <h2 className="font-serif-display text-xl sm:text-2xl font-normal mb-3" style={{ color: 'hsl(var(--ct-ink))' }}>{section.heading}</h2>
              <div className="space-y-3">
                {section.body.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
              </div>
            </section>
          ))}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
