import { Types } from "mongoose";
import { Document, Schema, model } from "mongoose";


interface IUser extends Document {
    username: string;
    email: string;
    password: string;
    isVerified: boolean,
    isAdmin: boolean,
    isBanned: boolean,
    subscription: Types.ObjectId | null,
    stripeCustomerId: string | null,
    favoriteRecipes: Types.ObjectId[]
}
 

const userSchema = new Schema<IUser>({
    username: {
        type: String,
        required: true,
        trim: true,
        minlength: 2,
        maxlength: 20
    },
    email: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        // One address is one account, whatever its casing (also lowercases query filters).
        lowercase: true,
    },
    password: {
        type: String,
        required: true,
        trim: true,
        minlength: 8
    },

    subscription: {
      type: Types.ObjectId,
      ref: "Subscription",
      default: null,
    },

    stripeCustomerId: { type: String, default: null },
    isBanned: { type: Boolean, default: false },
    favoriteRecipes: [{ type: Schema.Types.ObjectId, ref: "Recipe" }],
    isVerified: { type: Boolean, default: false },
    isAdmin: { type: Boolean, default: false }
}, {
    timestamps: true,
    toJSON: {
        virtuals: true,
        // The hash never leaves the server, whichever query forgot to deselect it.
        transform: (_doc, ret: Record<string, unknown>) => {
            delete ret.password;
            return ret;
        },
    },
    toObject: { virtuals: true },
})


userSchema.virtual("comments", {
    ref: "Comment",
    localField: "_id",
    foreignField: "userId",
})


const User = model<IUser>("User", userSchema);


export default User
