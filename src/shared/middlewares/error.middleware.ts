import { NextFunction, Request, Response } from "express";
import fs from "fs";
import { HttpError } from "@shared/errors/HttpError";





export const notFound = (req: Request, res: Response, next: NextFunction) => {
    const error = new Error(`Not Found - ${req.originalUrl}`);
    res.status(404);
    next(error);
}





export const errorHandler = (err: Error, req: Request, res: Response, next: NextFunction) => {
    // A failed request never leaves its uploaded image behind in the temp folder.
    if (req.file?.path && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
    }
    if (err instanceof HttpError) {
        res.status(err.status).json({ message: err.message, ...err.body });
        return;
    }
    // Keep a status a middleware set on purpose (notFound's 404); anything else left over
    // (200, or a 201 a handler set before it failed) is a server error.
    const statusCode = res.statusCode >= 400 ? res.statusCode : 500;
    res.status(statusCode);
    res.json({
        message: err.message,
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
    });
}
