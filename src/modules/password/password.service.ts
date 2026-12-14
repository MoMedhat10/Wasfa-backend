import bcrypt from "bcryptjs";
import User from "@modules/users/user.model";
import { logActivity } from "@modules/activity/activity.service";
import { sendPasswordResetEmail } from "@modules/email/email.service";
import { HttpError } from "@shared/errors/HttpError";
import { logger } from "@shared/utils/logger";
import { EmailInput, NewPasswordInput } from "./password.validation";
import { findValidToken, issueToken } from "@modules/verification/verificationToken.service";
import { findUserFromLink } from "@modules/users/user.lookup";


/**
 * Email a password reset link to the account with this address. An unknown address gets
 * the same quiet success, so the endpoint never reveals which emails have an account.
 */
export const sendResetLink = async (data: EmailInput) => {
    const { email } = data;

    const user = await User.findOne({ email });
    if (!user) {
        return;
    }

    const verificationToken = await issueToken(user._id, "reset-password");

    try {
        await sendPasswordResetEmail({ email, username: user.username, userId: user._id.toString() }, verificationToken.token);
    } catch (error) {
        logger.error({ err: error, userId: user._id.toString() }, "Failed to send password reset email");
        throw new HttpError(500, "Failed to send reset password link!");
    }

    await logActivity({
        user: user._id,
        action: "REQUESTED_RESET_PASSWORD",
        targetId: user._id,
        targetModel: "User",
        details: {
            message: `User ${user.username} requested a password reset link`
        }
    });
};


/** The user and token behind a reset link; throws when either is gone. */
const findResetTarget = async (userId: string, token: string) => {
    const user = await findUserFromLink(userId);

    const verificationToken = await findValidToken(user._id, token, "reset-password");
    if (!verificationToken) {
        throw new HttpError(400, "Invalid link!");
    }

    return { user, verificationToken };
};


/** Throws unless the reset link is still valid. */
export const checkResetLink = async (userId: string, token: string) => {
    await findResetTarget(userId, token);
};


/** Set a new password through a reset link (this also verifies the account). */
export const resetPassword = async (userId: string, token: string, data: NewPasswordInput) => {
    const { user, verificationToken } = await findResetTarget(userId, token);

    if (!user.isVerified) {
        user.isVerified = true;
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(data.password, salt);

    user.password = hashedPassword;
    await user.save();
    await verificationToken.deleteOne();

    await logActivity({
        user: user._id,
        action: "RESET_PASSWORD",
        targetId: user._id,
        targetModel: "User",
        details: {
            message: `User ${user.username} successfully reset their password`
        }
    });
};
