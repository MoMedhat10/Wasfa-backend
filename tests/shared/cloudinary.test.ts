/**
 * The Cloudinary wrapper. Every other test fakes this whole file; here the Cloudinary SDK itself
 * is replaced instead, so we can check what the wrapper asks Cloudinary to do and how it reports
 * Cloudinary's errors.
 */
import { describe, it, expect, vi } from "vitest";

// vi.hoisted: these exist before the (hoisted) vi.mock factory below runs.
const sdk = vi.hoisted(() => ({
    config: vi.fn(),
    upload: vi.fn(),
    destroy: vi.fn(),
    deleteResources: vi.fn(),
}));

vi.mock("cloudinary", () => ({
    v2: {
        config: sdk.config,
        uploader: { upload: sdk.upload, destroy: sdk.destroy },
        api: { delete_resources: sdk.deleteResources },
    },
}));

import { cloudinaryRemoveImage, cloudinaryRemoveImages, cloudinaryUploadImage } from "@shared/integrations/cloudinary";

describe("cloudinaryUploadImage", () => {
    it("uploads the file and returns Cloudinary's answer (with the image's URL and id)", async () => {
        const answer = { secure_url: "https://res.cloudinary.com/x/dish.png", public_id: "dish" };
        sdk.upload.mockResolvedValue(answer);

        const result = await cloudinaryUploadImage("/tmp/dish.png");

        expect(sdk.upload).toHaveBeenCalledWith("/tmp/dish.png", { resource_type: "auto" });
        expect(result).toBe(answer);
    });

    it("replaces Cloudinary's error with its own, so Cloudinary's details stay in the logs", async () => {
        sdk.upload.mockRejectedValue(new Error("Invalid api_key abc123"));

        const error = await cloudinaryUploadImage("/tmp/dish.png").catch((e) => e);

        expect(error.message).toBe("Internal Server Error! (cloudinary upload)");
        expect(error.message).not.toContain("api_key");
    });
});

describe("cloudinaryRemoveImage", () => {
    it("deletes the image by its public id", async () => {
        sdk.destroy.mockResolvedValue({ result: "ok" });

        expect(await cloudinaryRemoveImage("dish")).toEqual({ result: "ok" });
        expect(sdk.destroy).toHaveBeenCalledWith("dish");
    });

    it("reports a failure with its own message", async () => {
        sdk.destroy.mockRejectedValue(new Error("timeout"));

        await expect(cloudinaryRemoveImage("dish")).rejects.toThrow("Internal Server Error! (cloudinary delete)");
    });
});

describe("cloudinaryRemoveImages", () => {
    it("deletes several images in one call", async () => {
        sdk.deleteResources.mockResolvedValue({ deleted: { a: "deleted", b: "deleted" } });

        await cloudinaryRemoveImages(["a", "b"]);

        expect(sdk.deleteResources).toHaveBeenCalledWith(["a", "b"]);
    });

    it("reports a failure with its own message", async () => {
        sdk.deleteResources.mockRejectedValue(new Error("rate limited"));

        await expect(cloudinaryRemoveImages(["a"])).rejects.toThrow("Internal Server Error! (cloudinary delete many)");
    });
});
