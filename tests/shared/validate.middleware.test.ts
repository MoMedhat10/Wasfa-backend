/**
 * Unit tests for the small request-checking middlewares, called directly with fake
 * req / res / next (lesson 7) — no HTTP, no database.
 */
import { describe, it, expect, vi } from "vitest";
import { z } from "zod";
import { Request, Response } from "express";
import { validateBody } from "@shared/middlewares/validate.middleware";
import validateObjectIds from "@shared/middlewares/validateObjectId";
import { requireUpload } from "@shared/middlewares/upload.middleware";
import { HttpError } from "@shared/errors/HttpError";

/** A fake res that records status() and json() calls. */
const fakeRes = () => {
    const res = { status: vi.fn(), json: vi.fn() };
    res.status.mockReturnValue(res);
    return res;
};

describe("validateBody", () => {
    const schema = z.object({
        name: z.string().trim().min(2, "Too short"),
        servings: z.coerce.number(),
        level: z.string().default("Easy"),
    });

    it("calls next() with no error for a valid body", () => {
        const req = { body: { name: "Koshari", servings: "4" } } as Request;
        const next = vi.fn();

        validateBody(schema)(req, {} as Response, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect(next).toHaveBeenCalledWith();
    });

    it("replaces req.body with the parsed result: trimmed, coerced, defaults filled in", () => {
        const req = { body: { name: "  Koshari  ", servings: "4" } } as Request;

        validateBody(schema)(req, {} as Response, vi.fn());

        expect(req.body).toEqual({ name: "Koshari", servings: 4, level: "Easy" });
    });

    it("removes fields the schema doesn't list (so clients can't sneak in isAdmin)", () => {
        const req = { body: { name: "Koshari", servings: 4, isAdmin: true } } as Request;

        validateBody(schema)(req, {} as Response, vi.fn());

        expect(req.body).not.toHaveProperty("isAdmin");
    });

    it("throws a 400 'Validation failed' listing the bad fields, and does not call next()", () => {
        const req = { body: { name: "K", servings: 4 } } as Request;
        const next = vi.fn();

        let thrown: unknown;
        try {
            validateBody(schema)(req, {} as Response, next);
        } catch (error) {
            thrown = error;
        }

        expect(thrown).toBeInstanceOf(HttpError);
        expect((thrown as HttpError).status).toBe(400);
        expect((thrown as HttpError).body).toEqual({ errors: [{ field: "name", message: "Too short" }] });
        expect(next).not.toHaveBeenCalled();
    });

    it("rejects a missing body as invalid", () => {
        const req = { body: undefined } as Request;

        expect(() => validateBody(schema)(req, {} as Response, vi.fn())).toThrow(HttpError);
    });
});

describe("validateObjectIds", () => {
    const call = (id: string) => {
        const req = { params: { id } } as unknown as Request<{ id: string }>;
        const res = fakeRes();
        const next = vi.fn();
        validateObjectIds(req, res as unknown as Response, next);
        return { res, next };
    };

    it("calls next() for a valid id", () => {
        const { res, next } = call("64b7f0c2a1b2c3d4e5f60718");

        expect(next).toHaveBeenCalledTimes(1);
        expect(res.status).not.toHaveBeenCalled();
    });

    it.each(["not-an-id", "123", "aaaaaaaaaaaa", "zzzzzzzzzzzzzzzzzzzzzzzz"])(
        "answers 400 'Invalid ID' for %j and does not call next()",
        (id) => {
            const { res, next } = call(id);

            expect(res.status).toHaveBeenCalledWith(400);
            expect(res.json).toHaveBeenCalledWith({ message: "Invalid ID" });
            expect(next).not.toHaveBeenCalled();
        },
    );
});

describe("requireUpload", () => {
    it("calls next() when multer attached a file", () => {
        const req = { file: { path: "/tmp/images/1.png" } } as Request;
        const next = vi.fn();

        requireUpload(req, {} as Response, next);

        expect(next).toHaveBeenCalledTimes(1);
    });

    it("throws a 400 'No image provided.' when there is no file", () => {
        const req = {} as Request;
        const next = vi.fn();

        expect(() => requireUpload(req, {} as Response, next)).toThrow(new HttpError(400, "No image provided."));
        expect(next).not.toHaveBeenCalled();
    });
});
