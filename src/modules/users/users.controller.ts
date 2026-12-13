import { Request, Response } from "express";
import asyncHandler from "express-async-handler";
import { listUsers, toggleBan } from "./users.service";


/**
 * @desc    Get all users
 * @route   /api/users
 * @method  GET
 * @access  private (admins)
 */
export const getAllUsers = asyncHandler(async (req: Request, res: Response) => {
    const { search, role, status } = req.query;
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 10;

    res.json(await listUsers({ search, role, status, page, limit }));
})



/** 
 * @desc    toggle ban user
 * @route   /api/users/toggle-ban/:id
 * @method  PUT
 * @access  private (Admins Only)
 */
export const toggleBanUser = asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    const isBanned = await toggleBan(req.params.id, req.user?._id);

    res.status(200).json({
        message: `User ${isBanned ? "banned" : "unbanned"} successfully`,
        isBanned
    });
});
