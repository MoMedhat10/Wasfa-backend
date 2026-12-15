/**
 * The /api/recipes routes through the whole app. The rules are tested in recipe.service.test.ts
 * and recipe-matching.service.test.ts; here: who may call what, uploads, and route wiring.
 */
import "../../helpers/mocks";
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import request from "supertest";
import app from "../../../src/app";
import Recipe from "@modules/recipes/recipe.model";
import { cloudinaryUploadImage } from "@shared/integrations/cloudinary";
import { useTestDb } from "../../helpers/db";
import { authHeader } from "../../helpers/auth";
import { createRecipe, createUser } from "../../helpers/factories";

useTestDb();

/** A real 1×1 PNG. */
const PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64",
);

/** Where multer writes uploads before they go to Cloudinary. */
const uploadDir = path.join(__dirname, "../../../src/images");
const filesInUploadDir = () => (fs.existsSync(uploadDir) ? fs.readdirSync(uploadDir).length : 0);

/** Sends the admin form the way the browser does: multipart, every value text. */
const postRecipe = (headers: Record<string, string>, fields: Record<string, string> = {}) => {
    const req = request(app).post("/api/recipes").set(headers);
    const form = {
        name: "Koshari",
        description: "Rice, lentils and pasta",
        ingredients: "1 cup rice,1 cup lentils",
        instructions: "Cook,Serve",
        cookTime: "45",
        servings: "4",
        premium: "true",
        ...fields,
    };
    for (const [key, value] of Object.entries(form)) req.field(key, value);
    return req;
};

// ---------------------------------------------------------------------------

describe("POST /api/recipes", () => {
    it("creates a recipe from the admin form (201)", async () => {
        const admin = await createUser({ isAdmin: true });
        const before = filesInUploadDir();

        const res = await postRecipe(authHeader(admin)).attach("image", PNG, "dish.png");

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ name: "Koshari", premium: true, cookTime: 45, servings: 4, level: "Easy" });
        expect(res.body.ingredients).toEqual(["1 cup rice", "1 cup lentils"]);
        expect(cloudinaryUploadImage).toHaveBeenCalledOnce();
        expect(filesInUploadDir()).toBe(before); // the temporary file is gone
    });

    it("answers 401 without a token, and 403 for a normal user", async () => {
        const user = await createUser();

        expect((await postRecipe({}).attach("image", PNG, "dish.png")).status).toBe(401);
        expect((await postRecipe(authHeader(user)).attach("image", PNG, "dish.png")).status).toBe(403);
        expect(await Recipe.countDocuments()).toBe(0);
    });

    it("answers 400 without an image", async () => {
        const admin = await createUser({ isAdmin: true });

        const res = await postRecipe(authHeader(admin));

        expect(res.status).toBe(400);
        expect(res.body.message).toBe("No image provided.");
    });

    it("answers 400 when the file isn't an image", async () => {
        const admin = await createUser({ isAdmin: true });

        const res = await postRecipe(authHeader(admin)).attach("image", Buffer.from("hello"), "notes.txt");

        expect(res.status).toBe(400);
    });

    it("answers 413, not 500, for an image over 5 MB, and leaves no file behind", async () => {
        const admin = await createUser({ isAdmin: true });
        const before = filesInUploadDir();

        const res = await postRecipe(authHeader(admin)).attach("image", Buffer.alloc(5 * 1024 * 1024 + 1), "huge.png");

        expect(res.status).toBe(413);
        expect(res.body.message).toBe("Image is too large (5 MB at most)");
        expect(filesInUploadDir()).toBe(before);
        expect(cloudinaryUploadImage).not.toHaveBeenCalled();
    });

    it("answers 400 with the field errors for an invalid form, and removes the upload", async () => {
        const admin = await createUser({ isAdmin: true });
        const before = filesInUploadDir();

        const res = await postRecipe(authHeader(admin), { name: "K", servings: "50" }).attach("image", PNG, "dish.png");

        expect(res.status).toBe(400);
        expect(res.body.errors).toEqual([
            { field: "name", message: "Name must be at least 2 characters long" },
            { field: "servings", message: "Servings cannot exceed 20" },
        ]);
        expect(filesInUploadDir()).toBe(before);
    });
});

// ---------------------------------------------------------------------------

describe("GET /api/recipes", () => {
    it("lists recipes for anyone", async () => {
        await createRecipe({ name: "Koshari" });

        const res = await request(app).get("/api/recipes");

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ total: 1, page: 1, limit: 6, totalPages: 1 });
        expect(res.body.recipes[0].name).toBe("Koshari");
    });

    it("understands the exact query string the home page sends", async () => {
        await createRecipe({ name: "Koshari" });

        const res = await request(app).get(
            "/api/recipes?sortBy=rating&sort=desc&filter=all&limit=12&ingredients=&page=1&type=undefined&search=",
        );

        expect(res.status).toBe(200);
        expect(res.body.recipes.map((r: { name: string }) => r.name)).toEqual(["Koshari"]);
    });

    it.each([
        ["regex characters in the search", "?search=("],
        ["a negative page", "?page=-3"],
        ["a repeated sort", "?sortBy=name&sortBy=rating"],
    ])("answers 200, not 500, for %s", async (_label, queryString) => {
        const res = await request(app).get(`/api/recipes${queryString}`);

        expect(res.status).toBe(200);
    });
});

// ---------------------------------------------------------------------------

describe("routes next to /:id", () => {
    it("GET /api/recipes/count gives an admin the number of recipes", async () => {
        const admin = await createUser({ isAdmin: true });
        await createRecipe();
        await createRecipe();

        const res = await request(app).get("/api/recipes/count").set(authHeader(admin));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ count: 2 });
    });

    it("GET /api/recipes/count is admins only", async () => {
        const user = await createUser();

        expect((await request(app).get("/api/recipes/count")).status).toBe(401);
        expect((await request(app).get("/api/recipes/count").set(authHeader(user))).status).toBe(403);
    });

    it("GET /api/recipes/match finds recipes by what the cook has", async () => {
        await createRecipe({ name: "Omelette", ingredients: ["2 eggs"] });

        const res = await request(app).get("/api/recipes/match?have=egg");

        expect(res.status).toBe(200);
        expect(res.body.recipes.map((r: { name: string }) => r.name)).toEqual(["Omelette"]);
    });

    it("GET /api/recipes/match tells the caller how many searches are left today", async () => {
        const res = await request(app).get("/api/recipes/match?have=egg");

        expect(res.body.quota).toMatchObject({ plan: "GUEST", limit: 3, used: 1, remaining: 2 });
    });

    it("GET /api/recipes/ingredients lists the ingredient suggestions", async () => {
        const res = await request(app).get("/api/recipes/ingredients");

        expect(res.status).toBe(200);
        expect(res.body).toHaveProperty("ingredients");
        expect(res.body).toHaveProperty("combos");
    });
});

// ---------------------------------------------------------------------------

describe("GET /api/recipes/:id", () => {
    it("shows a free recipe to anyone", async () => {
        const recipe = await createRecipe({ instructions: ["Boil"] });

        const res = await request(app).get(`/api/recipes/${recipe._id}`);

        expect(res.status).toBe(200);
        expect(res.body.instructions).toEqual(["Boil"]);
    });

    it("locks a premium recipe for an anonymous visitor", async () => {
        const recipe = await createRecipe({ premium: true, instructions: ["Secret"] });

        const res = await request(app).get(`/api/recipes/${recipe._id}`);

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ locked: true, instructions: [] });
    });

    it("opens a premium recipe for a subscriber", async () => {
        const user = await createUser({ plan: "PRO" });
        const recipe = await createRecipe({ premium: true, instructions: ["Secret"] });

        const res = await request(app).get(`/api/recipes/${recipe._id}`).set(authHeader(user));

        expect(res.body.instructions).toEqual(["Secret"]);
    });

    it("answers 401 for a bad token, instead of quietly treating the caller as anonymous", async () => {
        const recipe = await createRecipe();

        const res = await request(app).get(`/api/recipes/${recipe._id}`).set({ Authorization: "Bearer nonsense" });

        expect(res.status).toBe(401);
    });

    it("answers 400 for a bad id and 404 for an unknown one", async () => {
        expect((await request(app).get("/api/recipes/abc")).status).toBe(400);
        expect((await request(app).get("/api/recipes/6650f0c2a1b2c3d4e5f60718")).status).toBe(404);
    });
});

// ---------------------------------------------------------------------------

describe("PUT /api/recipes/:id", () => {
    it("lets an admin change some fields", async () => {
        const admin = await createUser({ isAdmin: true });
        const recipe = await createRecipe({ name: "Old", level: "Hard" });

        const res = await request(app).put(`/api/recipes/${recipe._id}`).set(authHeader(admin)).send({ name: "New" });

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ name: "New", level: "Hard" });
    });

    it("answers 401 without a token, and 403 for a normal user", async () => {
        const user = await createUser();
        const recipe = await createRecipe({ name: "Old" });

        expect((await request(app).put(`/api/recipes/${recipe._id}`).send({ name: "New" })).status).toBe(401);
        expect((await request(app).put(`/api/recipes/${recipe._id}`).set(authHeader(user)).send({ name: "New" })).status).toBe(403);
        expect((await Recipe.findById(recipe._id))?.name).toBe("Old");
    });

    it("answers 400 for an invalid change", async () => {
        const admin = await createUser({ isAdmin: true });
        const recipe = await createRecipe();

        const res = await request(app).put(`/api/recipes/${recipe._id}`).set(authHeader(admin)).send({ servings: 0 });

        expect(res.status).toBe(400);
    });
});

// ---------------------------------------------------------------------------

describe("PUT /api/recipes/upload-image/:id", () => {
    it("lets an admin replace the image", async () => {
        const admin = await createUser({ isAdmin: true });
        const recipe = await createRecipe();

        const res = await request(app)
            .put(`/api/recipes/upload-image/${recipe._id}`)
            .set(authHeader(admin))
            .attach("image", PNG, "new.png");

        expect(res.status).toBe(200);
        expect(res.body.image.url).toMatch(/^https:\/\/res\.cloudinary\.test\//);
    });

    it("answers 403 for a normal user and 400 without an image", async () => {
        const admin = await createUser({ isAdmin: true });
        const user = await createUser();
        const recipe = await createRecipe();
        const url = `/api/recipes/upload-image/${recipe._id}`;

        expect((await request(app).put(url).set(authHeader(user)).attach("image", PNG, "new.png")).status).toBe(403);
        expect((await request(app).put(url).set(authHeader(admin))).status).toBe(400);
    });
});

// ---------------------------------------------------------------------------

describe("DELETE /api/recipes/:id", () => {
    it("lets an admin delete a recipe", async () => {
        const admin = await createUser({ isAdmin: true });
        const recipe = await createRecipe();

        const res = await request(app).delete(`/api/recipes/${recipe._id}`).set(authHeader(admin));

        expect(res.status).toBe(200);
        expect(res.body.message).toBe("Recipe deleted successfully");
        expect(await Recipe.findById(recipe._id)).toBeNull();
    });

    it("answers 401 without a token, and 403 for a normal user", async () => {
        const user = await createUser();
        const recipe = await createRecipe();

        expect((await request(app).delete(`/api/recipes/${recipe._id}`)).status).toBe(401);
        expect((await request(app).delete(`/api/recipes/${recipe._id}`).set(authHeader(user))).status).toBe(403);
        expect(await Recipe.findById(recipe._id)).not.toBeNull();
    });
});

// ---------------------------------------------------------------------------

describe("PUT /api/recipes/favorite/:id", () => {
    it("lets a subscriber save a recipe", async () => {
        const user = await createUser({ plan: "BASIC" });
        const recipe = await createRecipe();

        const res = await request(app).put(`/api/recipes/favorite/${recipe._id}`).set(authHeader(user));

        expect(res.status).toBe(200);
        expect(res.body.favoriteRecipes).toEqual([recipe._id.toString()]);
        expect(res.body).not.toHaveProperty("password");
    });

    it("answers 403 for a FREE user", async () => {
        const user = await createUser();
        const recipe = await createRecipe();

        const res = await request(app).put(`/api/recipes/favorite/${recipe._id}`).set(authHeader(user));

        expect(res.status).toBe(403);
    });

    it("answers 401 without a token", async () => {
        const recipe = await createRecipe();

        expect((await request(app).put(`/api/recipes/favorite/${recipe._id}`)).status).toBe(401);
    });
});

// ---------------------------------------------------------------------------

describe("daily search limits on /api/recipes/match", () => {
    /** Supertest keeps no cookies, so a guest "browser" is a cookie passed back by hand. */
    const guestSearch = (have: string, cookie?: string, ip = "203.0.113.7") => {
        const req = request(app).get(`/api/recipes/match?have=${have}`).set("X-Forwarded-For", ip);
        return cookie ? req.set("Cookie", cookie) : req;
    };
    const cookieOf = (res: request.Response) =>
        ([] as string[]).concat(res.headers["set-cookie"] ?? []).find(c => c.startsWith("wasfa_gid="))!.split(";")[0];

    it("gives a guest 3 different searches a day, then 429 with the quota", async () => {
        const first = await guestSearch("egg");
        const cookie = cookieOf(first);
        await guestSearch("rice", cookie);
        await guestSearch("onion", cookie);

        const res = await guestSearch("tomato", cookie);

        expect(res.status).toBe(429);
        expect(res.body).toMatchObject({ code: "SEARCH_LIMIT", quota: { plan: "GUEST", limit: 3, remaining: 0 } });
    });

    it("sets the guest cookie once and keeps it", async () => {
        const first = await guestSearch("egg");
        const cookie = cookieOf(first);

        expect(first.headers["set-cookie"]?.[0]).toMatch(/HttpOnly/);
        expect((await guestSearch("rice", cookie)).headers["set-cookie"]).toBeUndefined();
    });

    it("replaces a guest cookie that isn't a real id", async () => {
        const res = await guestSearch("egg", "wasfa_gid=forged");

        expect(cookieOf(res)).not.toBe("wasfa_gid=forged");
    });

    it("counts a guest by IP, so a fresh cookie doesn't reset the limit", async () => {
        for (const have of ["egg", "rice", "onion"]) await guestSearch(have);

        expect((await guestSearch("tomato")).status).toBe(429);
        expect((await guestSearch("tomato", undefined, "198.51.100.9")).status).toBe(200);
    });

    it("doesn't count repeating today's search, or an empty list", async () => {
        const cookie = cookieOf(await guestSearch("egg,rice"));
        await guestSearch("rice,egg", cookie);
        const empty = await guestSearch("", cookie);

        expect(empty.body).toEqual({ recipes: [] });
        expect((await guestSearch("onion", cookie)).body.quota).toMatchObject({ used: 2, remaining: 1 });
    });

    it.each([
        [undefined, 10],
        ["BASIC", 30],
        ["PRO", 60],
    ] as const)("gives a %s user %i searches a day", async (plan, limit) => {
        const user = await createUser(plan ? { plan } : {});

        const res = await request(app).get("/api/recipes/match?have=egg").set(authHeader(user));

        expect(res.body.quota).toMatchObject({ plan: plan ?? "FREE", limit, used: 1 });
    });

    it("refuses a FREE user's 11th search", async () => {
        const user = await createUser();
        for (let i = 0; i < 10; i++) {
            expect((await request(app).get(`/api/recipes/match?have=item${i}`).set(authHeader(user))).status).toBe(200);
        }

        const res = await request(app).get("/api/recipes/match?have=one-more").set(authHeader(user));

        expect(res.status).toBe(429);
        expect(res.body.quota).toMatchObject({ plan: "FREE", limit: 10 });
    });

    it("never limits an admin", async () => {
        const admin = await createUser({ isAdmin: true });

        const res = await request(app).get("/api/recipes/match?have=egg").set(authHeader(admin));

        expect(res.body.quota).toMatchObject({ plan: "ADMIN", limit: null });
    });

    it("GET /api/recipes/match/quota reports usage without counting", async () => {
        const user = await createUser({ plan: "PRO" });
        await request(app).get("/api/recipes/match?have=egg").set(authHeader(user));

        const quota = () => request(app).get("/api/recipes/match/quota").set(authHeader(user));
        await quota();
        const res = await quota();

        expect(res.status).toBe(200);
        expect(res.body.quota).toMatchObject({ plan: "PRO", limit: 60, used: 1, remaining: 59 });
    });

    it("GET /api/recipes/match/quota works for a guest", async () => {
        const res = await request(app).get("/api/recipes/match/quota");

        expect(res.body.quota).toMatchObject({ plan: "GUEST", limit: 3, used: 0, remaining: 3 });
    });
});
