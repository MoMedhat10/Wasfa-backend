import { Types } from "mongoose";
import { sortByType, sortType } from "@shared/types/query";


export interface CommentData {
    recipeId: Types.ObjectId;
    userId: Types.ObjectId;
    body: string;
    rating: number;
}

export interface CommentFilter {
    sortBy?: sortByType | "newest" | "oldest" | "high-rated" | "low-rated";
    sort?: sortType;
    page?: string;
    limit?: string;
}
