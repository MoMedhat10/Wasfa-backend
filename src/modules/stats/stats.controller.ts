import { Request, Response } from "express";
import asyncHandler from "express-async-handler";
import { getDashboardCounts } from "./stats.service";

/**
 * @desc    Get dashboard stats (users, recipes, comments)
 * @route   GET /api/stats
 * @access  private (Admin only)
 */
export const getDashboardStats = asyncHandler(async (req: Request, res: Response) => {
    res.status(200).json(await getDashboardCounts());
});
