import { z } from "zod";
import { HttpError } from "@shared/errors/HttpError";

/**
 * Checks data against a schema and throws a 400 with the field errors when it fails.
 * Callers keep using the raw input afterwards (the schemas trim strings, so the
 * parsed values would differ from what is stored today, e.g. passwords).
 */
export const assertValid = (schema: z.ZodType, data: unknown): void => {
    const result = schema.safeParse(data);
    if (!result.success) {
        throw new HttpError(400, "Validation failed", {
            errors: result.error.issues.map(issue => ({
                field: issue.path.join("."),
                message: issue.message
            }))
        });
    }
};
