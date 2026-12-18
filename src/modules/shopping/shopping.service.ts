import { Types } from "mongoose";
import ShoppingList, { IShoppingItem } from "./shoppingList.model";
import Recipe from "@modules/recipes/recipe.model";
import { HttpError } from "@shared/errors/HttpError";
import { AddItemsInput, UpdateItemInput } from "./shopping.validation";


/** Most items one list holds, so a document can't grow without bound. */
export const MAX_ITEMS = 150;

/** An item as the client sees it. */
export interface ShoppingItemView {
    id: string;
    name: string;
    quantity: string;
    recipes: { id: string; name: string }[];
    checked: boolean;
}

const toView = (item: IShoppingItem): ShoppingItemView => ({
    id: String(item._id),
    name: item.name,
    quantity: item.quantity ?? "",
    recipes: (item.recipes ?? []).map(r => ({ id: String(r.id), name: r.name })),
    checked: item.checked,
});

/** Newest first, so what was just added is at the top. */
const view = (items: IShoppingItem[] | undefined) => [...(items ?? [])].reverse().map(toView);

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();


/** The user's list; a user who has never added anything gets an empty one (nothing is created). */
export const getList = async (userId: string) => {
    const list = await ShoppingList.findOne({ user: userId }).lean<{ items: IShoppingItem[] }>();
    return view(list?.items);
};


/**
 * Adds items, merging with what's already there: the same name (any case) is one item.
 * Still to buy: the new amount and recipe are added to it ("2 cups + 1 cup").
 * Already ticked off: it goes back on the list with the new amount.
 */
export const addItems = async (userId: string, { items }: AddItemsInput) => {
    const recipeIds = [...new Set(items.map(i => i.recipeId).filter((id): id is string => !!id))];
    const recipes = recipeIds.length
        ? await Recipe.find({ _id: { $in: recipeIds } }).select("name").lean<{ _id: Types.ObjectId; name: string }[]>()
        : [];
    const recipeName = new Map(recipes.map(r => [String(r._id), r.name]));

    const list = (await ShoppingList.findOne({ user: userId })) ?? new ShoppingList({ user: userId, items: [] });

    for (const { name, quantity = "", recipeId } of items) {
        // An id that isn't a recipe (deleted since) just isn't linked.
        const source = recipeId && recipeName.has(recipeId) ? { id: new Types.ObjectId(recipeId), name: recipeName.get(recipeId)! } : null;
        const existing = list.items.find(i => sameName(i.name, name));

        if (!existing) {
            list.items.push({ name, quantity, recipes: source ? [source] : [], checked: false });
            continue;
        }
        if (existing.checked) {
            existing.checked = false;
            existing.quantity = quantity;
            existing.recipes = source ? [source] : [];
            continue;
        }
        if (quantity) {
            existing.quantity = existing.quantity ? `${existing.quantity} + ${quantity}` : quantity;
        }
        if (source && !existing.recipes.some(r => String(r.id) === String(source.id))) {
            existing.recipes.push(source);
        }
    }

    if (list.items.length > MAX_ITEMS) {
        throw new HttpError(400, `Your list is full (${MAX_ITEMS} items). Clear what you've bought to make room.`);
    }

    await list.save();
    return view(list.items);
};


const itemOn = async (userId: string, itemId: string) => {
    const list = await ShoppingList.findOne({ user: userId });
    const item = list?.items.id(itemId);
    if (!list || !item) {
        throw new HttpError(404, "Item not found");
    }
    return { list, item };
};


/** Tick an item off (or back on), or fix its name or amount. */
export const updateItem = async (userId: string, itemId: string, changes: UpdateItemInput) => {
    const { list, item } = await itemOn(userId, itemId);
    if (changes.checked !== undefined) item.checked = changes.checked;
    if (changes.name !== undefined) item.name = changes.name;
    if (changes.quantity !== undefined) item.quantity = changes.quantity;
    await list.save();
    return view(list.items);
};


export const removeItem = async (userId: string, itemId: string) => {
    const { list, item } = await itemOn(userId, itemId);
    item.deleteOne();
    await list.save();
    return view(list.items);
};


/** Empties the list, or only takes off what's ticked. */
export const clearItems = async (userId: string, { checkedOnly }: { checkedOnly: boolean }) => {
    const list = await ShoppingList.findOneAndUpdate(
        { user: userId },
        { $pull: { items: checkedOnly ? { checked: true } : {} } },
        { new: true },
    ).lean<{ items: IShoppingItem[] }>();
    return view(list?.items);
};
