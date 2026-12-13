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
    const statusCode = res.statusCode >= 400 ? res.statusCode : 500;
    if (statusCode >= 500) {
        res.err = err;
    }
    res.status(statusCode);
    res.json({
        message: err.message,
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
    });
}
