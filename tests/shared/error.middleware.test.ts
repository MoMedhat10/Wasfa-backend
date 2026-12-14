/**
 * notFound + errorHandler, tested on a tiny Express app whose routes throw on purpose.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import express from "express";
import request from "supertest";
import fs from "fs";
import os from "os";
import path from "path";
import { errorHandler, notFound } from "@shared/middlewares/error.middleware";
import { HttpError } from "@shared/errors/HttpError";

let tempFile = "";

const app = express();
app.use(express.json());
app.get("/http-error", () => {
    throw new HttpError(409, "Already exists", { field: "email" });
});
app.get("/plain-error", () => {
    throw new Error("Something broke inside");
});
app.get("/async-error", async () => {
    throw new HttpError(404, "Recipe not found"); // Express 5 forwards async errors by itself
});
app.post("/created-then-failed", (_req, res) => {
    res.status(201);
    throw new Error("Failed after setting 201");
});
app.post("/upload-then-fail", (req, _res) => {
    // Pretend multer saved an upload, then the handler failed.
    (req as express.Request & { file: { path: string } }).file = { path: tempFile } as never;
    throw new HttpError(400, "Bad recipe");
});
app.post("/json", (req, res) => {
    res.json(req.body);
});
app.use(notFound);
app.use(errorHandler);

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("errorHandler with an HttpError", () => {
    it("answers with the error's status, message and body fields", async () => {
        const res = await request(app).get("/http-error");

        expect(res.status).toBe(409);
        expect(res.body).toEqual({ message: "Already exists", field: "email" });
    });

    it("handles errors thrown in async handlers", async () => {
        const res = await request(app).get("/async-error");

        expect(res.status).toBe(404);
        expect(res.body.message).toBe("Recipe not found");
    });
});

describe("errorHandler with any other error", () => {
    it("answers 500", async () => {
        const res = await request(app).get("/plain-error");

        expect(res.status).toBe(500);
    });

    it("answers 500 even if the handler had already set a success status (201)", async () => {
        const res = await request(app).post("/created-then-failed");

        expect(res.status).toBe(500);
    });

    it("hides the stack trace outside development", async () => {
        vi.stubEnv("NODE_ENV", "production");

        const res = await request(app).get("/plain-error");

        expect(res.body.stack).toBeUndefined();
    });

    it("includes the stack trace in development", async () => {
        vi.stubEnv("NODE_ENV", "development");

        const res = await request(app).get("/plain-error");

        expect(res.body.stack).toMatch(/Error: Something broke inside/);
    });
});

describe("errorHandler with client mistakes caught by express.json()", () => {
    it("answers 400 (not 500) for malformed JSON", async () => {
        const res = await request(app).post("/json").set("Content-Type", "application/json").send('{"name": ');

        expect(res.status).toBe(400);
    });

    it("answers 413 (not 500) for a body over the size limit", async () => {
        const huge = { text: "x".repeat(200 * 1024) }; // express.json's default limit is 100kb

        const res = await request(app).post("/json").send(huge);

        expect(res.status).toBe(413);
    });
});

describe("errorHandler and uploads", () => {
    it("deletes the uploaded temp file when the request fails", async () => {
        tempFile = path.join(os.tmpdir(), `wasfa-test-${Date.now()}.png`);
        fs.writeFileSync(tempFile, "fake image");

        const res = await request(app).post("/upload-then-fail");

        expect(res.status).toBe(400);
        expect(fs.existsSync(tempFile)).toBe(false);
    });
});

describe("notFound", () => {
    it("answers 404 with the path in the message", async () => {
        const res = await request(app).get("/no/such/route");

        expect(res.status).toBe(404);
        expect(res.body.message).toBe("Not Found - /no/such/route");
    });
});
