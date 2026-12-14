import { describe, it, expect } from "vitest";
import { HttpError } from "@shared/errors/HttpError";

describe("HttpError", () => {
    it("keeps the status code and message it was created with", () => {
        const error = new HttpError(404, "Recipe not found");

        expect(error.status).toBe(404);
        expect(error.message).toBe("Recipe not found");
    });

    it("is a real Error named HttpError, so errorHandler can recognise it", () => {
        const error = new HttpError(400, "Bad request");

        expect(error).toBeInstanceOf(Error);
        expect(error).toBeInstanceOf(HttpError);
        expect(error.name).toBe("HttpError");
    });

    it("has an empty body by default", () => {
        expect(new HttpError(400, "Bad request").body).toEqual({});
    });

    it("carries extra fields for the response body", () => {
        const error = new HttpError(400, "Validation failed", { errors: [{ field: "email", message: "Invalid" }] });

        expect(error.body).toEqual({ errors: [{ field: "email", message: "Invalid" }] });
    });
});
