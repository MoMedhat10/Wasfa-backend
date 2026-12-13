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
