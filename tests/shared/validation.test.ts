import { describe, it, expect, test } from "vitest";
import { z } from "zod";
import { objectId, validationError } from "@shared/utils/validation";
import { HttpError } from "@shared/errors/HttpError";

describe("objectId", () => {
    it("accepts a 24-character hex id", () => {
        expect(objectId.safeParse("64b7f0c2a1b2c3d4e5f60718").success).toBe(true);
    });

    it("accepts uppercase hex", () => {
        expect(objectId.safeParse("64B7F0C2A1B2C3D4E5F60718").success).toBe(true);
    });

    test.each([
        ["too short", "64b7f0c2a1b2c3d4e5f6071"],
        ["too long", "64b7f0c2a1b2c3d4e5f607189"],
        ["a non-hex character", "64b7f0c2a1b2c3d4e5f6071z"],
        ["empty", ""],
    ])("rejects an id that is %s", (_why, id) => {
        const result = objectId.safeParse(id);

        expect(result.success).toBe(false);
        expect(result.error?.issues[0].message).toBe("Invalid ID");
    });
});

describe("validationError", () => {
    const schema = z.object({
        email: z.string().email("Invalid email address"),
        profile: z.object({ age: z.number().min(18, "Too young") }),
    });

    const errorFor = (input: unknown) => {
        const result = schema.safeParse(input);
        if (result.success) throw new Error("expected the input to be invalid");
        return validationError(result.error);
    };

    it("is a 400 HttpError with the message 'Validation failed'", () => {
        const error = errorFor({ email: "nope", profile: { age: 30 } });

        expect(error).toBeInstanceOf(HttpError);
        expect(error.status).toBe(400);
        expect(error.message).toBe("Validation failed");
    });

    it("lists every invalid field with its message", () => {
        const error = errorFor({ email: "nope", profile: { age: 10 } });

        expect(error.body).toEqual({
            errors: [
                { field: "email", message: "Invalid email address" },
                { field: "profile.age", message: "Too young" }, // nested paths are joined with dots
            ],
        });
    });
});
