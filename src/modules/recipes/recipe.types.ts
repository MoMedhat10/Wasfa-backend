import { filterType, sortByType, sortType } from "@shared/types/query";


/** Query string of GET /api/recipes. */
export interface RecipeFilter {
    sortBy?: sortByType;
    sort?: sortType;
    filter?: filterType;
    page?: number;
    limit?: number;
    ingredients?: string | string[];
    search?: string;
    type?: string;
}
