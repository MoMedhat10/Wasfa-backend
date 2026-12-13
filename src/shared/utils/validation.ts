import { z } from "zod";
import { HttpError } from "@shared/errors/HttpError";


/** A MongoDB id in a request body. */
export const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid ID");


/** The 400 every validation failure answers with: { message: "Validation failed", errors: [{ field, message }] }. */
export const validationError = (error: z.ZodError) =>
    new HttpError(400, "Validation failed", {
        errors: error.issues.map(issue => ({
            field: issue.path.join("."),
            message: issue.message
        }))
    });


/**
 * Checks data against a schema and throws a 400 with the field errors when it fails.
 * Callers keep using the raw input afterwards (the schemas trim strings, so the
 * parsed values would differ from what is stored today, e.g. passwords).
 */
export const assertValid = (schema: z.ZodType, data: unknown): void => {
    const result = schema.safeParse(data);
    if (!result.success) {
        throw validationError(result.error);
    }
};
