import { NextFunction, Request, Response } from "express";
import fs from "fs";
import { HttpError } from "@shared/errors/HttpError";





export const notFound = (req: Request, res: Response, next: NextFunction) => {
    const error = new Error(`Not Found - ${req.originalUrl}`);
    res.status(404);
    next(error);
}



export const errorHandler = (err: Error, req: Request, res: Response, next: NextFunction) => {
    if (req.file?.path && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
    }
    if (err instanceof HttpError) {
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
    res.json({
        message: err.message,
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
    });
}
