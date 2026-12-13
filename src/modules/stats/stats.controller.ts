import { Request, Response } from "express";
import { getDashboardCounts } from "./stats.service";

/**
 * @desc    Get dashboard stats (users, recipes, comments)
 * @route   GET /api/stats
 * @access  private (Admin only)
 */
export const getDashboardStats = async (req: Request, res: Response) => {
    const result = await getDashboardCounts();
    res.status(200).json(result);
};
