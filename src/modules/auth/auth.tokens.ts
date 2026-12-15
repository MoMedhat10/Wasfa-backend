import jwt from "jsonwebtoken";
import { AuthUser } from "@shared/types/auth";


export const generateAccessToken = (user: AuthUser) => {
    return jwt.sign({ _id: user._id, isAdmin: user.isAdmin, isBanned: user.isBanned }, process.env.TOKENS_SECRET_KEY!, {
        expiresIn: "5m",
    }); 
}


/** `tokenVersion`: the user's current one; refreshAccessToken refuses the token once it changes. */
export const generateRefreshToken = (user: AuthUser, tokenVersion = 0) => {
    return jwt.sign({ _id: user._id, isAdmin: user.isAdmin, isBanned: user.isBanned, tv: tokenVersion }, process.env.TOKENS_SECRET_KEY!, {
        expiresIn: "30d",
    });
}
