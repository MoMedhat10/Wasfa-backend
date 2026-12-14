/**
 * App-wide API checks: real HTTP requests through the whole Express app
 * (CORS, helmet, rate limiter, logger, routes, error handler) — without starting a server.
 *
 * No database here: every request is answered BEFORE it reaches MongoDB
 * (auth checks, id validation, 404s, signature checks).
 */
import { describe, it, expect } from "vitest";
import request from "supertest";
import app from "../../src/app";
import { generateAccessToken } from "@modules/auth/auth.tokens";

describe("GET /api/health", () => {
    it("answers 200 with { ok: true }", async () => {
        const res = await request(app).get("/api/health");

        expect(res.status).toBe(200);
        expect(res.body.ok).toBe(true);
    });
});

describe("unknown routes", () => {
    it("answer 404 with a 'Not Found' message", async () => {
        const res = await request(app).get("/api/does-not-exist");

        expect(res.status).toBe(404);
        expect(res.body.message).toBe("Not Found - /api/does-not-exist");
    });
});

describe("GET /api/profile/:id (protected)", () => {
    const id = "64b7f0c2a1b2c3d4e5f60718";

    it("answers 401 with no Authorization header", async () => {
        const res = await request(app).get(`/api/profile/${id}`);

        expect(res.status).toBe(401);
    });

    it("answers 401 with a garbage Bearer token", async () => {
        const res = await request(app).get(`/api/profile/${id}`).set("Authorization", "Bearer garbage");

        expect(res.status).toBe(401);
    });

    it("answers 400 'Invalid ID' for a valid token but an id like 'not-an-id'", async () => {
        const token = generateAccessToken({ _id: id, isAdmin: false });

        const res = await request(app).get("/api/profile/not-an-id").set("Authorization", `Bearer ${token}`);

        expect(res.status).toBe(400);
        expect(res.body.message).toBe("Invalid ID");
    });
});

describe("POST /api/webhooks/stripe", () => {
    it("answers 400 when the stripe-signature header is missing", async () => {
        const res = await request(app)
            .post("/api/webhooks/stripe")
            .set("Content-Type", "application/json")
            .send(JSON.stringify({ type: "checkout.session.completed" }));

        expect(res.status).toBe(400);
        expect(res.text).toBe("Missing signature");
    });

    it("answers 400 when the signature is fake", async () => {
        const res = await request(app)
            .post("/api/webhooks/stripe")
            .set("Content-Type", "application/json")
            .set("stripe-signature", "t=123,v1=fake")
            .send(JSON.stringify({ type: "checkout.session.completed" }));

        expect(res.status).toBe(400);
        expect(res.text).toBe("Webhook Error");
    });
});

describe("request bodies", () => {
    it("answers 400 (not 500) when the JSON body is malformed", async () => {
        const res = await request(app)
            .post("/api/auth/login")
            .set("Content-Type", "application/json")
            .send('{"email": ');

        expect(res.status).toBe(400);
    });
});

describe("request ids", () => {
    it("every response carries an x-request-id header", async () => {
        const res = await request(app).get("/api/does-not-exist");

        expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/); // a UUID
    });

    it("gives each request its own id", async () => {
        const first = await request(app).get("/api/health");
        const second = await request(app).get("/api/health");

        expect(first.headers["x-request-id"]).not.toBe(second.headers["x-request-id"]);
    });

    it("echoes back an x-request-id the client sent", async () => {
        const res = await request(app).get("/api/health").set("x-request-id", "trace-from-frontend-42");

        expect(res.headers["x-request-id"]).toBe("trace-from-frontend-42");
    });
});
