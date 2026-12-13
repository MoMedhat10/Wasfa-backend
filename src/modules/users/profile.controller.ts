import { Request, Response } from "express"
import asyncHandler from "express-async-handler"
import { deleteUser, getProfile } from "./users.service";



/**
 * @desc    Get user profile
 * @route   /api/profile/:id
 * @method  GET
 * @access  private (logged in users)
 */
export const getUserProfile = asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    res.json(await getProfile(req.params.id, req.user));
})



/**
 * @desc    delete user profile
 * @route   /api/profile/:id
 * @method  DELETE
 * @access  private (admins)
 */
export const deleteUserProfile = asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    const { id: userId } = req.params;
    await deleteUser(userId, req.user);
    res.json({ message: 'User deleted', id: userId });
})
