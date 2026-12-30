// Build-time page HTML: each built page carries one set of head tags (its own) and its content.
import { describe, expect, it } from "vitest";
import { composePage, fileFor, visibleText } from "../../scripts/prerender-html";

const template = `<!doctype html><html lang="en"><head>
<meta name="robots" content="index, follow" />
<title>Generic title</title>
<meta name="description" content="Generic description">
<meta property="og:image" content="https://example.com/generic.png">
<meta name="twitter:image" content="https://example.com/generic.png">
<meta name="twitter:card" content="summary_large_image">
<meta property="og:type" content="website">
<meta property="og:title" content="Generic">
<meta property="og:url" content="https://chemtraceit.com/">
<script type="module" src="/assets/app.js"></script>
</head><body>
<div id="root"></div>
<script>/* guard */</script>
</body></html>`;

const head = `<title data-rh="true">Our Team | Chemtraceit</title>
<meta data-rh="true" name="description" content="Meet the team"/>
<meta data-rh="true" name="robots" content="index, follow"/>
<meta data-rh="true" property="og:image" content="https://chemtraceit.com/og/team.png"/>
<link data-rh="true" rel="canonical" href="https://chemtraceit.com/team"/>`;

const count = (html: string, needle: RegExp) => (html.match(needle) ?? []).length;

describe("composePage", () => {
  const html = composePage(template, { path: "/team", head, body: "<main><h1>Meet the team</h1><p>Aryan</p></main>" });

  it("replaces the generic head tags with the page's own, once each", () => {
    expect(html).not.toContain("Generic");
    expect(html).not.toContain("generic.png");
    expect(count(html, /<title/g)).toBe(1);
    expect(count(html, /name="description"/g)).toBe(1);
    expect(count(html, /name="robots"/g)).toBe(1);
    expect(count(html, /property="og:image"/g)).toBe(1);
    expect(html).toContain('href="https://chemtraceit.com/team"');
  });

  it("keeps tags the page does not set and the app script", () => {
    expect(html).toContain('property="og:type"');
    expect(html).toContain('src="/assets/app.js"');
  });

  it("puts the page content in the root, marked with its address", () => {
    expect(html).toContain('<div id="root" data-prerendered="/team"><main><h1>Meet the team</h1>');
    expect(visibleText(html)).toBe("Meet the team Aryan");
  });

  it("leaves a sign-in page empty and noindex", () => {
    const shell = composePage(template, { path: null, head: '<meta data-rh="true" name="robots" content="noindex, nofollow"/>', body: "" });
    expect(shell).toContain('<div id="root"></div>');
    expect(shell).toContain("noindex, nofollow");
    expect(shell).not.toContain("index, follow\" />");
  });

  it("maps addresses to files", () => {
    expect(fileFor("/")).toBe("index.html");
    expect(fileFor("/team")).toBe("team/index.html");
    expect(fileFor("/admin/benchmark")).toBe("admin/benchmark/index.html");
  });
});
