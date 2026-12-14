import { Request, Response } from "express";
import { listRecentActivities } from "./activity.service";
import { pagination } from "@shared/utils/query";

/**
 * @desc    Get recent activities (Admin only)
 * @route   GET /api/activities
 * @access  private (Admin only)
 */
export const getRecentActivities = async (req: Request, res: Response) => {
    const { page, limit } = pagination(req.query, { defaultLimit: 5, maxLimit: 50 });

    const result = await listRecentActivities(page, limit);

    res.status(200).json(result);
};
