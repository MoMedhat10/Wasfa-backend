import { Types } from "mongoose";
import Activity from "./activity.model";
import { ActivityAction, ActivityTarget } from "./activity.types";


type Id = Types.ObjectId | string;

interface ActivityEntry {
    /** Who did it. */
    user: Id | undefined;
    action: ActivityAction;
    targetId?: Id;
    targetModel?: ActivityTarget;
    details?: Record<string, unknown>;
}


/** Write one entry to the activity log shown on the admin dashboard. */
export const logActivity = async (entry: ActivityEntry) => {
    await Activity.create(entry);
};


/** Newest activities first, one page at a time. */
export const listRecentActivities = async (page: number, limit: number) => {
    const skip = (page - 1) * limit;

    const activities = await Activity.find()
        .sort({ createdAt: -1 }) 
        .skip(skip)
        .limit(limit)
        .populate("user", "username email profilePhoto"); 

    const total = await Activity.countDocuments();

    return {
        activities,
        total,
        page,
        totalPages: Math.ceil(total / limit)
    };
};
