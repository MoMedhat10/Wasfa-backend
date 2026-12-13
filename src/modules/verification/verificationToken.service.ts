import crypto from "crypto";
import { Types } from "mongoose";
import VerificationToken, { TOKEN_TTL_SECONDS, TokenPurpose } from "./verificationToken.model";


const newToken = () => crypto.randomBytes(32).toString("hex");


/**
 * A fresh one-time token for an emailed link. Earlier tokens of the same purpose
 * are removed, so only the newest link works and it always has the full 24 hours.
 */
export const issueToken = async (userId: Types.ObjectId, purpose: TokenPurpose) => {
    await VerificationToken.deleteMany({ userId, purpose });
    return VerificationToken.create({ userId, purpose, token: newToken() });
};


/**
 * The token behind an emailed link, if it is for this purpose and under 24 hours old.
 * Tokens from before purposes existed (no purpose) are accepted until they expire.
 */
export const findValidToken = (userId: Types.ObjectId, token: string, purpose: TokenPurpose) =>
    VerificationToken.findOne({
        userId,
        token,
        purpose: { $in: [purpose, null] },
        // Checked here too: the TTL sweep can leave an expired token for up to a minute.
        createdAt: { $gt: new Date(Date.now() - TOKEN_TTL_SECONDS * 1000) },
    });
