import mongoose, { Model, Schema } from "mongoose";


/** Usage documents are only read on their own day; MongoDB deletes them a day after. */
export const USAGE_TTL_SECONDS = 2 * 24 * 60 * 60;


export interface ISearchUsage {
    /** Who searched: "u:<userId>", "g:<guest cookie id>" or "ip:<client ip>". */
    key: string;
    /** The Cairo calendar day, "YYYY-MM-DD". */
    day: string;
    /** Each distinct ingredient set searched that day ("onion,rice"); its length is the count. */
    queries: string[];
    createdAt: Date;
}



const SearchUsageSchema = new Schema<ISearchUsage>(
    {
        key: { type: String, required: true },
        day: { type: String, required: true },
        queries: { type: [String], default: [] },
    },
    {
        timestamps: { createdAt: true, updatedAt: false },
    }
);

// One document per searcher per day: the unique index is what makes the limit hold under concurrent searches.
SearchUsageSchema.index({ key: 1, day: 1 }, { unique: true });
SearchUsageSchema.index({ createdAt: 1 }, { expireAfterSeconds: USAGE_TTL_SECONDS });



const SearchUsage: Model<ISearchUsage> = mongoose.model<ISearchUsage>("SearchUsage", SearchUsageSchema);

export default SearchUsage;
