import { NextFunction, Request, Response } from "express";
import { HttpError } from "@shared/errors/HttpError";
import multer from "multer";
import path from "path";
import fs from "fs";


const uploadDir = path.join(__dirname, "../../images");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    if (file) {
      // Safer filename: Timestamp + Random Number + Extension
      const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
      cb(null, uniqueSuffix + path.extname(file.originalname));
    } 
  },
});

const MAX_IMAGE_MB = 5;

const photoUpload = multer({
  storage: storage,
  fileFilter: function (req, file, cb) {
    if (file.mimetype.startsWith("image")) {
      cb(null, true);
    } else {
      
      cb(null , false);
    }
  },
  limits: {
    fileSize: 1024 * 1024 * MAX_IMAGE_MB,
  },
});

export default photoUpload;

/** Multer's errors are the client's mistake (file too big, unexpected field): the HttpError for one, if it is one. */
export const toUploadError = (err: unknown) => {
  if (!(err instanceof multer.MulterError)) return undefined;
  return err.code === "LIMIT_FILE_SIZE"
    ? new HttpError(413, `Image is too large (${MAX_IMAGE_MB} MB at most)`)
    : new HttpError(400, err.message);
};

/** After photoUpload: rejects the request when no image came with it (or it wasn't an image). */
export const requireUpload = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.file) {
    throw new HttpError(400, "No image provided.");
  }
  next();
};
