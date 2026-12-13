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
    const statusCode = res.statusCode === 200 ? 500 : res.statusCode;
    res.status(statusCode);
    res.json({
        message: err.message,
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
    });
}
