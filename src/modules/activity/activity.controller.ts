import { Request, Response } from "express";
import { listRecentActivities } from "./activity.service";

/**
 * @desc    Get recent activities (Admin only)
 * @route   GET /api/activities
 * @access  private (Admin only)
 */
export const getRecentActivities = async (req: Request, res: Response) => {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 5;

    const result = await listRecentActivities(page, limit);

    res.status(200).json(result);
};
