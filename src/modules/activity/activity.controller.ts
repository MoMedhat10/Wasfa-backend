import { Request, Response } from "express";
import asyncHandler from "express-async-handler";
import { listRecentActivities } from "./activity.service";

/**
 * @desc    Get recent activities (Admin only)
 * @route   GET /api/activities
 * @access  private (Admin only)
 */
export const getRecentActivities = asyncHandler(async (req: Request, res: Response) => {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 5;

    res.status(200).json(await listRecentActivities(page, limit));
});
