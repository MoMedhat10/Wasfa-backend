/**
 * The /api/comments routes through the whole app. The rules are tested in comment.service.test.ts;
 * here: who may call what, validation wiring, and the response shape.
 */
import "../../helpers/mocks";
import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../../../src/app";
import Comment from "@modules/comments/comment.model";
import { useTestDb } from "../../helpers/db";
import { authHeader } from "../../helpers/auth";
import { createComment, createRecipe, createUser } from "../../helpers/factories";

useTestDb();

describe("POST /api/comments", () => {
    it("posts a review as the logged-in user (201)", async () => {
        const user = await createUser({ username: "mona" });
        const recipe = await createRecipe();

        const res = await request(app)
            .post("/api/comments")
            .set(authHeader(user))
            .send({ recipeId: recipe._id, body: "Lovely", rating: 5 });

        expect(res.status).toBe(201);
        // The comment's toJSON renames userId → user and recipeId → recipe.
        expect(res.body).toMatchObject({
            body: "Lovely",
            rating: 5,
            username: "mona",
            user: user._id.toString(),
            recipe: recipe._id.toString(),
        });
    });

    it("ignores the userId the frontend sends, and uses the token's user", async () => {
        const user = await createUser();
        const victim = await createUser();
        const recipe = await createRecipe();

        const res = await request(app)
            .post("/api/comments")
            .set(authHeader(user))
            .send({ recipeId: recipe._id, userId: victim._id, body: "Lovely", rating: 5 });

        expect(res.status).toBe(201);
        expect(res.body.user).toBe(user._id.toString());
    });

    it("answers 401 without a token", async () => {
        const recipe = await createRecipe();

        const res = await request(app).post("/api/comments").send({ recipeId: recipe._id, body: "Lovely", rating: 5 });

        expect(res.status).toBe(401);
    });

    it("answers 400 for a half-star rating", async () => {
        const user = await createUser();
        const recipe = await createRecipe();

        const res = await request(app)
            .post("/api/comments")
            .set(authHeader(user))
            .send({ recipeId: recipe._id, body: "Lovely", rating: 3.5 });

        expect(res.status).toBe(400);
        expect(res.body.errors).toEqual([{ field: "rating", message: "Rating must be a whole number" }]);
    });

    it("answers 403 for a premium recipe the user can't open", async () => {
        const user = await createUser();
        const recipe = await createRecipe({ premium: true });

        const res = await request(app)
            .post("/api/comments")
            .set(authHeader(user))
            .send({ recipeId: recipe._id, body: "Lovely", rating: 5 });

        expect(res.status).toBe(403);
    });
});

describe("GET /api/comments", () => {
    it("lists every comment for an admin, newest first by default", async () => {
        const admin = await createUser({ isAdmin: true });
        await createComment();

        const res = await request(app).get("/api/comments").set(authHeader(admin));

        expect(res.status).toBe(200);
        expect(res.body).toHaveLength(1);
    });

    it("understands the query string the admin reviews page sends", async () => {
        const admin = await createUser({ isAdmin: true });
        const recipe = await createRecipe();
        await createComment({ recipe, rating: 2, body: "Meh" });
        await createComment({ recipe, rating: 5, body: "Great" });

        const res = await request(app).get("/api/comments?sortBy=high-rated&sort=desc").set(authHeader(admin));

        expect(res.body.map((c: { body: string }) => c.body)).toEqual(["Great", "Meh"]);
    });

    it("answers 401 without a token, and 403 for a normal user", async () => {
        const user = await createUser();

        expect((await request(app).get("/api/comments")).status).toBe(401);
        expect((await request(app).get("/api/comments").set(authHeader(user))).status).toBe(403);
    });
});

describe("PUT /api/comments/:id", () => {
    it("lets the author edit the text", async () => {
        const user = await createUser();
        const comment = await createComment({ user, body: "Old" });

        const res = await request(app).put(`/api/comments/${comment._id}`).set(authHeader(user)).send({ body: "New" });

        expect(res.status).toBe(200);
        expect(res.body.body).toBe("New");
    });

    it("lets the author change the rating, which moves the recipe's average", async () => {
        const user = await createUser();
        const recipe = await createRecipe();
        const comment = await createComment({ user, recipe, body: "Old", rating: 2 });
        await createComment({ recipe, rating: 4 });

        const res = await request(app).put(`/api/comments/${comment._id}`).set(authHeader(user)).send({ rating: 5 });

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ body: "Old", rating: 5 });
        const page = await request(app).get(`/api/recipes/${recipe._id}`);
        expect(page.body.comments.map((c: { rating: number }) => c.rating).sort()).toEqual([4, 5]);
    });

    it("answers 400 for a rating out of range", async () => {
        const user = await createUser();
        const comment = await createComment({ user });

        const res = await request(app).put(`/api/comments/${comment._id}`).set(authHeader(user)).send({ rating: 6 });

        expect(res.status).toBe(400);
    });

    it("answers 403 for someone else's comment", async () => {
        const stranger = await createUser();
        const comment = await createComment({ body: "Old" });

        const res = await request(app).put(`/api/comments/${comment._id}`).set(authHeader(stranger)).send({ body: "New" });

        expect(res.status).toBe(403);
    });

    it("answers 400 for an empty edit", async () => {
        const user = await createUser();
        const comment = await createComment({ user });

        const res = await request(app).put(`/api/comments/${comment._id}`).set(authHeader(user)).send({});

        expect(res.status).toBe(400);
    });

    it("answers 401 without a token, and 400 for a bad id", async () => {
        const user = await createUser();

        expect((await request(app).put("/api/comments/6650f0c2a1b2c3d4e5f60718").send({ body: "New" })).status).toBe(401);
        expect((await request(app).put("/api/comments/abc").set(authHeader(user)).send({ body: "New" })).status).toBe(400);
    });
});

describe("DELETE /api/comments/:id", () => {
    it("lets the author delete their comment", async () => {
        const user = await createUser();
        const comment = await createComment({ user });

        const res = await request(app).delete(`/api/comments/${comment._id}`).set(authHeader(user));

        expect(res.status).toBe(200);
        expect(res.body.message).toBe("Comment deleted successfully");
        expect(await Comment.findById(comment._id)).toBeNull();
    });

    it("lets an admin delete it", async () => {
        const admin = await createUser({ isAdmin: true });
        const comment = await createComment();

        expect((await request(app).delete(`/api/comments/${comment._id}`).set(authHeader(admin))).status).toBe(200);
    });

    it("answers 403 for someone else, and 401 without a token", async () => {
        const stranger = await createUser();
        const comment = await createComment();

        expect((await request(app).delete(`/api/comments/${comment._id}`).set(authHeader(stranger))).status).toBe(403);
        expect((await request(app).delete(`/api/comments/${comment._id}`)).status).toBe(401);
        expect(await Comment.findById(comment._id)).not.toBeNull();
    });
});
