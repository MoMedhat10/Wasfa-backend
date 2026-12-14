import { Types } from "mongoose";
import User from "./user.model";
import { HttpError } from "@shared/errors/HttpError";


/**
 * The user behind the id in an emailed link (verify email, reset password).
 * A mangled id is simply an unknown user: 404 "User not found!", not a server error.
 */
export const findUserFromLink = async (userId: string) => {
    const user = Types.ObjectId.isValid(userId) ? await User.findById(userId) : null;
    if (!user) {
        throw new HttpError(404, "User not found!");
    }
    return user;
};
