import { Document, Schema, model, Types } from "mongoose";

export interface IActivity extends Document {
    user: Types.ObjectId;
    action: string;
    details?: Record<string, any>;
    targetId?: Types.ObjectId;
    targetModel?: string;   // for optional population
}

const activitySchema = new Schema<IActivity>(
    {
        user: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        action: {
            type: String,
            required: true,
            trim: true,
        },
        details: {
            type: Schema.Types.Mixed,
        },
        targetId: {
            type: Schema.Types.ObjectId,
        },
        targetModel: {
            type: String,
            trim: true,
        },
    },
    { timestamps: true }
);

const Activity = model<IActivity>("Activity", activitySchema);


export default Activity;
