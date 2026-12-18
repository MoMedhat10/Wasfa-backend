import { Request, Response } from "express";
import mongoose from "mongoose";
import * as shoppingService from "./shopping.service";
import { AddItemsInput, UpdateItemInput } from "./shopping.validation";
import { HttpError } from "@shared/errors/HttpError";

// Every route is protectedRoute: the list is always the caller's own, never one named in the URL.
const owner = (req: Request) => req.user!._id;

const itemIdOf = (req: Request<{ itemId: string }>) => {
    if (!mongoose.Types.ObjectId.isValid(req.params.itemId)) {
        throw new HttpError(400, "Invalid ID");
    }
    return req.params.itemId;
};


/**
 * @desc    the caller's shopping list, newest first
 * @route   /api/shopping-list
 * @method  GET
 * @access  private (logged in users)
 */
export const getList = async (req: Request, res: Response) => {
    res.status(200).json({ items: await shoppingService.getList(owner(req)) });
}


/**
 * @desc    add items (from a recipe or typed in); names already on the list are merged
 * @route   /api/shopping-list/items
 * @method  POST
 * @access  private (logged in users)
 */
export const addItems = async (req: Request<{}, {}, AddItemsInput>, res: Response) => {
    res.status(200).json({ items: await shoppingService.addItems(owner(req), req.body) });
}


/**
 * @desc    tick an item off, or change its name or amount
 * @route   /api/shopping-list/items/:itemId
 * @method  PATCH
 * @access  private (logged in users)
 */
export const updateItem = async (req: Request<{ itemId: string }, {}, UpdateItemInput>, res: Response) => {
    res.status(200).json({ items: await shoppingService.updateItem(owner(req), itemIdOf(req), req.body) });
}


/**
 * @desc    remove one item
 * @route   /api/shopping-list/items/:itemId
 * @method  DELETE
 * @access  private (logged in users)
 */
export const removeItem = async (req: Request<{ itemId: string }>, res: Response) => {
    res.status(200).json({ items: await shoppingService.removeItem(owner(req), itemIdOf(req)) });
}


/**
 * @desc    empty the list, or only remove ticked items (?checked=true)
 * @route   /api/shopping-list
 * @method  DELETE
 * @access  private (logged in users)
 */
export const clearList = async (req: Request<{}, {}, {}, { checked?: string }>, res: Response) => {
    const checkedOnly = req.query.checked === "true";
    res.status(200).json({ items: await shoppingService.clearItems(owner(req), { checkedOnly }) });
}
