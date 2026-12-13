import mongoose, { Document, Schema, Model, Types } from "mongoose";


/** What an emailed link is for; a token only works for its own purpose. */
export type TokenPurpose = "verify-email" | "reset-password";

/** How long an emailed link stays valid (the emails promise 24 hours). */
export const TOKEN_TTL_SECONDS = 24 * 60 * 60;


interface IVerificationToken extends Document {
    userId: Types.ObjectId;
    token: string;
    /** Missing on tokens issued before purposes existed. */
    purpose?: TokenPurpose;
    createdAt: Date;
}



const VerificationTokenSchema: Schema = new Schema(
    {
        userId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        token: {
            type: String,
            required: true,
        },
        purpose: {
            type: String,
            enum: ["verify-email", "reset-password"],
        },
    },
    {
        timestamps: true,
    }
);

// MongoDB deletes expired tokens itself (its sweep runs about once a minute).
VerificationTokenSchema.index({ createdAt: 1 }, { expireAfterSeconds: TOKEN_TTL_SECONDS });



const VerificationToken: Model<IVerificationToken> =
  mongoose.model<IVerificationToken>("VerificationToken", VerificationTokenSchema);

export default VerificationToken;
