import { Request, Response } from "express";
import { listUsers, toggleBan } from "./users.service";
import { pagination } from "@shared/utils/query";


/**
 * @desc    Get all users
 * @route   /api/users
 * @method  GET
 * @access  private (admins)
 */
export const getAllUsers = async (req: Request, res: Response) => {
    const { search, role, status } = req.query;
    const { page, limit } = pagination(req.query, { defaultLimit: 10, maxLimit: 100 });

    res.json(await listUsers({ search, role, status, page, limit }));
}



/** 
 * @desc    toggle ban user
 * @route   /api/users/toggle-ban/:id
 * @method  PUT
 * @access  private (Admins Only)
 */
export const toggleBanUser = async (req: Request<{ id: string }>, res: Response) => {
    const isBanned = await toggleBan(req.params.id, req.user?._id);

    res.status(200).json({
        message: `User ${isBanned ? "banned" : "unbanned"} successfully`,
        isBanned
    });
};
