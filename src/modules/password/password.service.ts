import bcrypt from "bcryptjs";
import User from "@modules/users/user.model";
import { logActivity } from "@modules/activity/activity.service";
import { sendEmail } from "@shared/integrations/email";
import { HttpError } from "@shared/errors/HttpError";
import { assertValid } from "@shared/utils/validation";
import { generateResetPasswordEmailTemplate } from "@modules/auth/auth.emails";
import { emailSchema, newPasswordSchema } from "./password.validation";
import { findOrCreateVerificationToken, findVerificationToken } from "@modules/verification/verificationToken.service";


/** Email a password reset link to the account with this address. */
export const sendResetLink = async (data: { email: string }) => {
    const { email } = data;
    assertValid(emailSchema, data);

    const user = await User.findOne({ email });
    if (!user) {
        throw new HttpError(404, "User not found!");
    }

    const verificationToken = await findOrCreateVerificationToken(user._id);

    const template = generateResetPasswordEmailTemplate({
        username: user.username,
        id: user._id.toString()
    }, verificationToken.token);

    try {
        await sendEmail({
            userEmail: email!,
            subject: "Reset Password",
            htmlContent: template,
            senderName: "Wasfa"
        });
    } catch (error) {
        console.log(error);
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
    const user = await User.findById(userId);
    if (!user) {
        throw new HttpError(404, "User not found!");
    }

    const verificationToken = await findVerificationToken(user._id, token);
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
export const resetPassword = async (userId: string, token: string, data: { password: string }) => {
    assertValid(newPasswordSchema, data);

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
