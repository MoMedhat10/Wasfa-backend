import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { validationError } from "@shared/utils/validation";


/**
 * Rejects a request whose body doesn't match the schema (400 "Validation failed"),
 * and otherwise replaces req.body with the parsed result: trimmed, coerced, defaults
 * filled in, and fields the schema doesn't list removed.
 */
export const validateBody = (schema: z.ZodType) =>
    function validateBody(req: Request, _res: Response, next: NextFunction) {
        const result = schema.safeParse(req.body);
        if (!result.success) {
            throw validationError(result.error);
        }
        req.body = result.data;
        next();
    };
