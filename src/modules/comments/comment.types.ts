import { sortByType, sortType } from "@shared/types/query";


export interface CommentFilter {
    sortBy?: sortByType | "newest" | "oldest" | "high-rated" | "low-rated";
    sort?: sortType;
    page?: string;
    limit?: string;
}
