import { NextFunction, Request, Response } from "express";
import fs from "fs";
import { HttpError } from "@shared/errors/HttpError";
import { toUploadError } from "./upload.middleware";





export const notFound = (req: Request, res: Response, next: NextFunction) => {
    const error = new Error(`Not Found - ${req.originalUrl}`);
    res.status(404);
    next(error);
}



export const errorHandler = (err: Error, req: Request, res: Response, next: NextFunction) => {
    if (req.file?.path && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
    }
    err = toUploadError(err) ?? err;
    if (err instanceof HttpError) {
        if (err.status >= 500) {
            res.err = err; // logged by pino-http with its real stack
        }
        res.status(err.status).json({ message: err.message, ...err.body });
        return;
    }
    // Errors from Express's own parsers carry the client-error status they stand for
    // (malformed JSON → 400, body too large → 413); those are the client's mistake, not a crash.
    const clientStatus = (err as { status?: unknown }).status;
    const statusCode = res.statusCode >= 400
        ? res.statusCode
        : typeof clientStatus === "number" && clientStatus >= 400 && clientStatus < 500
            ? clientStatus
            : 500;
    if (statusCode >= 500) {
        res.err = err;
    }
    res.status(statusCode);

    const isDevelopment = process.env.NODE_ENV === "development";
    if (statusCode >= 500 && !isDevelopment) {
        // Unexpected errors can expose internals (database errors name collections and values).
        // The client gets a generic message; the real error is in the logs.
        res.json({ message: "Something went wrong" });
        return;
    }
    res.json({
        message: err.message,
        stack: isDevelopment ? err.stack : undefined
    });
}
