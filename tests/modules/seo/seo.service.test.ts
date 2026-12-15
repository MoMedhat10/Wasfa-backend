/**
 * Link-preview pages, sitemap and robots.txt: built from CLIENT_DOMAIN (http://localhost:5173 in tests).
 */
import { describe, it, expect } from "vitest";
import { ogImage, recipeSharePage, robotsTxt, sitemapXml } from "@modules/seo/seo.service";
import { useTestDb } from "../../helpers/db";
import { createRecipe } from "../../helpers/factories";

useTestDb();

const recipe = (overrides = {}) => ({
    _id: "6650f0c2a1b2c3d4e5f60718",
    name: "Koshari",
    description: "Rice, lentils and pasta",
    image: { url: "https://res.cloudinary.com/demo/image/upload/v1/koshari.jpg" },
    premium: false,
    cookTime: 45,
    servings: 4,
    ...overrides,
});

describe("ogImage", () => {
    it("crops a Cloudinary image to the link-preview size", () => {
        expect(ogImage("https://res.cloudinary.com/demo/image/upload/v1/koshari.jpg"))
            .toBe("https://res.cloudinary.com/demo/image/upload/c_fill,w_1200,h_630,g_auto,f_jpg,q_auto/v1/koshari.jpg");
    });

    it("keeps any other image as it is", () => {
        expect(ogImage("https://img.test/recipe.jpg")).toBe("https://img.test/recipe.jpg");
    });
});

describe("recipeSharePage", () => {
    it("carries the recipe's title, description, photo and link", () => {
        const html = recipeSharePage(recipe());

        expect(html).toContain("<title>Koshari · Wasfa recipe</title>");
        expect(html).toContain('<meta property="og:description" content="Rice, lentils and pasta · 45 min · Serves 4" />');
        expect(html).toContain('<meta property="og:image" content="https://res.cloudinary.com/demo/image/upload/c_fill,w_1200,h_630,g_auto,f_jpg,q_auto/v1/koshari.jpg" />');
        expect(html).toContain('<meta property="og:url" content="http://localhost:5173/recipe/6650f0c2a1b2c3d4e5f60718" />');
        expect(html).toContain('<meta property="og:type" content="article" />');
        expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
        expect(html).toContain('<link rel="canonical" href="http://localhost:5173/recipe/6650f0c2a1b2c3d4e5f60718" />');
    });

    it("marks a members' recipe", () => {
        expect(recipeSharePage(recipe({ premium: true }))).toContain("Serves 4 · Members’ recipe");
    });

    it("escapes what admins typed", () => {
        const html = recipeSharePage(recipe({ name: `<script>x</script>`, description: `"quoted" & more` }));

        expect(html).not.toContain("<script>");
        expect(html).toContain("&lt;script&gt;x&lt;/script&gt; · Wasfa recipe");
        expect(html).toContain("&quot;quoted&quot; &amp; more");
    });

    it("falls back to the site's own card and image", () => {
        const html = recipeSharePage(null);

        expect(html).toContain("<title>Wasfa · Cook with what you have</title>");
        expect(html).toContain('<meta property="og:image" content="http://localhost:5173/og-default.png" />');
        expect(html).toContain('<meta property="og:type" content="website" />');
    });

    it("uses the site image for a recipe without a photo", () => {
        expect(recipeSharePage(recipe({ image: undefined }))).toContain('content="http://localhost:5173/og-default.png"');
    });
});

describe("sitemapXml", () => {
    it("lists the public pages and every free recipe, not premium ones", async () => {
        const free = await createRecipe();
        const premium = await createRecipe({ premium: true });

        const xml = await sitemapXml();

        expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>/);
        expect(xml).toContain("<loc>http://localhost:5173/</loc>");
        expect(xml).toContain("<loc>http://localhost:5173/search</loc>");
        expect(xml).toContain("<loc>http://localhost:5173/plans</loc>");
        expect(xml).toMatch(new RegExp(`<loc>http://localhost:5173/recipe/${free._id}</loc><lastmod>\\d{4}-\\d{2}-\\d{2}</lastmod>`));
        expect(xml).not.toContain(String(premium._id));
    });
});

describe("robotsTxt", () => {
    it("allows the site, keeps private pages out, and points at the sitemap", () => {
        const txt = robotsTxt();

        expect(txt).toContain("User-agent: *\nAllow: /");
        expect(txt).toContain("Disallow: /admin");
        expect(txt).toContain("Disallow: /profile");
        expect(txt).toContain("Sitemap: http://localhost:5173/sitemap.xml");
    });
});
