# Chemtraceit roadmap — Chemical Intelligence Engine

- [x] CHE-50: role isolation verified against the live backend as a client, a moderator, a disabled moderator and without sign-in (84 attempts, all refused after fixes); closed the forced-password-change shortcut, disabled staff lose access at once, account permissions moved into one tested rule set, moderator form takes its role choices from the server's rules; 13 rule and form tests pass
- [x] CHE-55: staff routes (/admin, /moderator, /benchmark, /admin/benchmark) show the normal site title before access checks; staff-specific titles render only after authorisation; 4 logged-out regression tests and browser checks pass
- [x] CHE-52 (part one): public /terms and /privacy pages reuse the existing terms, confidentiality wording and effective date; footer and sign-in links, app-data/storage/contact notice, visitor analytics and hosting-cookie disclosures, sitemap and llms.txt added; 114 tests and logged-out browser checks pass
- [ ] Disabled accounts: the tools (`_shared/access.ts`) and the supplier price refresh read roles without the disabled flag, so a disabled account with a session opened earlier may keep using them for up to an hour (user decision, outside CHE-50)
- [ ] Moderators can read every account's profile, role and saved runs, including admins' (needed by their People and Saved runs tabs today); narrowing it to clients is a decision
- [x] CHE-46: route commentary is given only the displayed route steps, metrics and catalogue prices; sentences that contradict the panel are removed with the panel's value, unbacked ones are marked unverified, cut-off answers say so and offer Continue; 21 regression tests on the reviewed ibuprofen case pass; checked signed-in on ibuprofen (live answers and a simulated cut-off)
- [ ] CHE-54: Lovable hosting cannot send custom response headers, so no Content-Security-Policy or framing protection is set; nothing changed in the site. Draft policy trialled on the live public pages (only the font loader in index.html breaks under it). Needs a decision: host the pages on a service that sets headers, or accept a partial in-page policy without framing protection (user decision)
- [x] CHE-47: route summary prints yield and atom economy only from the panel's figures, each labelled; metric figures are stripped from route notes (stored ibuprofen note corrected); 8 regression tests compare the ibuprofen summary, CRO brief, commentary data and reopened saved runs with the panel; checked signed-in on 500 mg ibuprofen UK
- [ ] The panel's atom economy (22.3% for ibuprofen) is a rough estimate from molecular weight and reagent count, not a calculation from the reaction equations; a calculated figure needs a decision (user decision)
- [ ] Commentary check recognises substances by formula, catalogue names and a built-in list; an unusual reagent name it does not recognise is only caught by the "unverified" mark, not removed
- [x] CHE-45: research Q&A recognises chemicals without the analysis model, retrieves literature by keywords when meaning-based search is down, shows which claims each source backs, says plainly when nothing was retrieved or a model fell back; 23 regression tests pass; checked live on paracetamol, industrial ibuprofen and an unknown compound
- [ ] Hugging Face account is out of credits (402): meaning-based literature search and the backup AI models are off, so literature is matched by keywords only and includes loosely related papers. Needs credits added or another provider (user decision)
- [x] CHE-44: one procurement/invoice line per substance (names, formulas, aliases and structures merge; combined entries split; placeholders dropped), each line traced to its route step and supplier pack; invoices saved with a database-issued number that stays the same on reopen; 12 regression tests pass; checked signed-in on 500 mg ibuprofen (UK, reload, USA, PDF)
- [ ] Entries written as alternatives ("A or B") are listed and charged as both; needs a rule for choosing one (user decision)
- [x] CHE-43: invoice shows batch material cost and whole-pack purchase cost separately with the over-buy explanation; tax by production location with jurisdiction and basis (no VAT for USA); lines only from the selected route; 8 regression tests on 500 mg ibuprofen UK/GBP pass; checked signed-in for UK and USA, screen and PDF
- [ ] Batch material cost is a per-gram cost model, not built from supplier prices and per-reagent quantities; routes carry no reagent amounts yet (user decision whether to add them)
- [x] CHE-9: procurement tables read each reagent's own catalogue entry (no default supplier), honest price freshness labels, staff "Refresh prices" with per-material report; 8 rule tests pass, checked signed-in on ibuprofen and ethanol
- [ ] Supplier prices are all still estimates: suppliers block or ignore automatic checks, and 7 catalogue links are broken (404). Needs staff-entered prices, direct product links, or a paid supplier price service (user decision)

- [x] CHE-20: applied shared palette, logo placement, heading weights, motion accessibility, product copy and British dates; saved full reference and future-update rules; public pages/navigation verified and five currency regression tests passed. Signed-in page verification unavailable because the requesting user's email has no matching app account.
- [x] CHE-16: consistent selected currency across route prices, supplier offers, invoices and exports; five regression tests passed and signed-in ethanol switching/download verified

- [x] Stage 0 — Architecture report in Files
- [x] Stage 1 — Model router, compound database, chem-tools (RDKit), caching
- [x] Stage 2 — Literature ingestion + hybrid search, reaction database, graph edges
- [x] Stage 3 — Template-first retrosynthesis pipeline
- [x] Stage 4 — Orchestrator + evidence labels in the app (Research page, route badges)
- [x] Stage 5 — Projects (save answers), feedback buttons, validated facts, benchmark page
- [x] Groq key added and set as primary AI service
- [x] Moderator review screen for feedback → checked facts
- [ ] Grow benchmark from 21 to ~50 cases; bulk-import open reaction data (USPTO/ORD)
- [ ] Optional hosted multi-step retrosynthesis (AiZynthFinder on HF Space)
- [x] Admin/Moderator logins and pages
- [x] Invite-only access, client accounts, first-login password + terms signing, people search
- [ ] Solicitor review of Terms of Use draft (user action)
- [x] Universal SEO/AI-search brief: AI crawler policy in robots.txt, llms.txt, site.webmanifest, sitemap cleaned of invented dates, 8 automated SEO guardrail tests (13/13 pass with currency tests)
- [x] AI-search/GEO brief: Common questions section on home page, stable entity IDs linking structured data, Person entries for team, 4 extra guardrail tests (12/12 SEO tests pass, build OK)
