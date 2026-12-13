import crypto from "crypto";
import { Types } from "mongoose";
import VerificationToken from "./verificationToken.model";


const newToken = () => crypto.randomBytes(32).toString("hex");


/** A fresh one-time token for an email link (verify account, reset password). */
export const createVerificationToken = (userId: Types.ObjectId) =>
    VerificationToken.create({ userId, token: newToken() });


/** The user's pending token, or a new one if they have none. */
export const findOrCreateVerificationToken = async (userId: Types.ObjectId) =>
    (await VerificationToken.findOne({ userId })) ?? createVerificationToken(userId);


/** The token matching an email link, if it is still valid. */
export const findVerificationToken = (userId: Types.ObjectId, token: string) =>
    VerificationToken.findOne({ userId, token });
