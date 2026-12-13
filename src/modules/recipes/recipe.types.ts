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


/** Body of a recipe create/update (multipart form, so numbers and booleans may arrive as strings). */
export interface RecipeData {
    name: string;
    description: string;
    ingredients: string[] | string;
    instructions: string[] | string;
    level: string;
    cookTime: number;
    servings: number;
    premium: boolean;
}
