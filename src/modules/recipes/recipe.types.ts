/**
 * Query string of GET /api/recipes. Everything arrives as text (or a list, when repeated),
 * whatever the client meant, so listRecipes checks each value.
 */
export interface RecipeFilter {
    sortBy?: unknown;
    sort?: unknown;
    filter?: unknown;
    page?: unknown;
    limit?: unknown;
    ingredients?: unknown;
    search?: unknown;
    type?: unknown;
}
