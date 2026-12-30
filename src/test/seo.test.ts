// SEO guardrails: sitemap, robots.txt and index.html must stay crawl-correct.
import { readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import { PRIVATE_ROUTES, PUBLIC_PATHS, SHARE_IMAGES } from "@/content/routes";

const root = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");

const PRIVATE_PATHS = ["/app", "/research", "/welcome", "/admin", "/moderator", "/benchmark", "/auth"];

describe("sitemap.xml", () => {
  const sitemap = read("public/sitemap.xml");

  it("lists only the public pages as absolute production URLs", () => {
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual(["https://chemtraceit.com/", "https://chemtraceit.com/team", "https://chemtraceit.com/request-access", "https://chemtraceit.com/terms", "https://chemtraceit.com/privacy"]);
  });

  it("never lists private routes", () => {
    for (const p of PRIVATE_PATHS) expect(sitemap).not.toContain(`https://chemtraceit.com${p}`);
  });

  it("has no invented lastmod dates", () => {
    expect(sitemap).not.toContain("<lastmod>");
  });
});

describe("route lists", () => {
  const sitemap = read("public/sitemap.xml");
  const robots = read("public/robots.txt");

  it("lists every public page in the sitemap and nothing else", () => {
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual(PUBLIC_PATHS.map((p) => `https://chemtraceit.com${p}`));
  });

  it("keeps every sign-in, tool and staff page out of the sitemap and blocked in robots.txt", () => {
    const wildcard = robots.split("User-agent: *")[1] ?? "";
    const blocked = [...wildcard.matchAll(/Disallow: (\S+)/g)].map((m) => m[1]);
    for (const { path } of PRIVATE_ROUTES) {
      expect(PUBLIC_PATHS as readonly string[]).not.toContain(path);
      expect(sitemap).not.toContain(`https://chemtraceit.com${path}<`);
      expect(blocked.some((prefix) => path.startsWith(prefix))).toBe(true);
    }
  });

  it("treats /research as private", () => {
    expect(PRIVATE_ROUTES.map((r) => r.path)).toContain("/research");
  });

  it("gives each public page its own share image file", () => {
    const files = PUBLIC_PATHS.map((p) => SHARE_IMAGES[p].file);
    expect(new Set(files).size).toBe(PUBLIC_PATHS.length);
    for (const file of files) expect(() => readFileSync(resolve(root, `public${file}`))).not.toThrow();
  });
});

describe("robots.txt", () => {
  const robots = read("public/robots.txt");

  it("points crawlers at the production sitemap", () => {
    expect(robots).toContain("Sitemap: https://chemtraceit.com/sitemap.xml");
  });

  it("blocks every private route for the wildcard agent", () => {
    const wildcard = robots.split("User-agent: *")[1] ?? "";
    for (const p of PRIVATE_PATHS) expect(wildcard).toContain(`Disallow: ${p}`);
  });

  it("keeps model-training crawlers out", () => {
    for (const bot of ["GPTBot", "ClaudeBot", "CCBot"]) {
      const section = robots.split(`User-agent: ${bot}`)[1]?.split("User-agent:")[0] ?? "";
      expect(section).toContain("Disallow: /");
    }
  });
});

describe("index.html head", () => {
  const html = read("index.html");

  it("has a real title and description, not template defaults", () => {
    expect(html).not.toContain("Lovable App");
    expect(html).not.toContain("Lovable Generated Project");
    expect(html).toMatch(/<title>Chemtraceit/);
    expect(html).toMatch(/<meta name="description" content="[^"]{50,}"/);
  });

  it("references the web manifest and verification file assets that exist", () => {
    expect(html).toContain("/site.webmanifest");
    for (const asset of ["site.webmanifest", "favicon.ico", "icon-192.png", "apple-touch-icon.png", "logo-512.png"]) {
      expect(() => read(`public/${asset}`)).not.toThrow();
    }
  });

  it("uses one stable organisation identity", () => {
    expect(html).toContain('"@id":"https://chemtraceit.com/#org"');
    expect(html).toContain('"name":"Chemtraceit"');
  });

  it("has no invented AI meta tags", () => {
    for (const fake of ["ai-ranking", "ai-authority", "chatgpt-index"]) {
      expect(html).not.toContain(fake);
    }
  });
});

describe("llms.txt", () => {
  const llms = read("public/llms.txt");

  it("links only the public pages, matching the sitemap", () => {
    const links = [...llms.matchAll(/\]\((https:\/\/[^)]+)\)/g)].map((m) => m[1]);
    expect(links.sort()).toEqual(["https://chemtraceit.com/", "https://chemtraceit.com/privacy", "https://chemtraceit.com/request-access", "https://chemtraceit.com/team", "https://chemtraceit.com/terms"]);
  });

  it("never mentions private routes", () => {
    for (const p of PRIVATE_PATHS) expect(llms).not.toContain(p);
  });
});
