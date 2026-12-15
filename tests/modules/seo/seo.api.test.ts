/**
 * The SEO routes through the whole app: content types, caching, and unknown recipes.
 */
import "../../helpers/mocks";
import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../../../src/app";
import { useTestDb } from "../../helpers/db";
import { createRecipe } from "../../helpers/factories";

useTestDb();

describe("GET /api/share/recipe/:id", () => {
    it("sends a recipe's link-preview page as cacheable HTML", async () => {
        const recipe = await createRecipe({ name: "Koshari" });

        const res = await request(app).get(`/api/share/recipe/${recipe._id}`);

        expect(res.status).toBe(200);
        expect(res.headers["content-type"]).toMatch(/text\/html/);
        expect(res.headers["cache-control"]).toBe("public, max-age=3600");
        expect(res.text).toContain("<title>Koshari · Wasfa recipe</title>");
    });

    it("sends the site card with 404 for a recipe that doesn't exist", async () => {
        const res = await request(app).get("/api/share/recipe/6650f0c2a1b2c3d4e5f60718");

        expect(res.status).toBe(404);
        expect(res.text).toContain("<title>Wasfa · Cook with what you have</title>");
    });

    it("sends the site card with 404 for an id that isn't one", async () => {
        const res = await request(app).get("/api/share/recipe/not-an-id");

        expect(res.status).toBe(404);
        expect(res.headers["content-type"]).toMatch(/text\/html/);
    });
});

describe("GET /api/sitemap.xml", () => {
    it("sends XML", async () => {
        await createRecipe();

        const res = await request(app).get("/api/sitemap.xml");

        expect(res.status).toBe(200);
        expect(res.headers["content-type"]).toMatch(/application\/xml/);
        expect(res.text).toContain("<urlset");
    });
});

describe("GET /api/robots.txt", () => {
    it("sends plain text, cached for a day", async () => {
        const res = await request(app).get("/api/robots.txt");

        expect(res.status).toBe(200);
        expect(res.headers["content-type"]).toMatch(/text\/plain/);
        expect(res.headers["cache-control"]).toBe("public, max-age=86400");
        expect(res.text).toContain("Sitemap: http://localhost:5173/sitemap.xml");
    });
});
