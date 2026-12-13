import { v2 as cloudinary, UploadApiResponse } from "cloudinary";
import { logger } from "@shared/utils/logger";


cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});



export const cloudinaryUploadImage = async (
    fileToUpload: string
): Promise<UploadApiResponse> => {
    try {
        const data = await cloudinary.uploader.upload(fileToUpload, {
            resource_type: "auto",
        });

        return data;
    } catch (err) {
        logger.error({ err }, "Cloudinary upload failed");
        throw new Error("Internal Server Error! (cloudinary upload)");
    }
};


export const cloudinaryRemoveImage = async (
    imagePublicId: string
): Promise<{ result: string }> => {
    try {
        const result = await cloudinary.uploader.destroy(imagePublicId);
        return result;
    } catch (err) {
        logger.error({ err, imagePublicId }, "Cloudinary delete failed");
        throw new Error("Internal Server Error! (cloudinary delete)");
    }
};


export const cloudinaryRemoveImages = async (
    publicIds: string[]
): Promise<any> => {
    try {
        const result = await cloudinary.api.delete_resources(publicIds);
        return result;
    } catch (err) {
        logger.error({ err, count: publicIds.length }, "Cloudinary bulk delete failed");
        throw new Error("Internal Server Error! (cloudinary delete many)");
    }
};
