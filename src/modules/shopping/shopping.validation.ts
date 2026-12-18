import { z } from "zod";
import { objectId } from "@shared/utils/validation";


const itemName = z.string().trim().min(1, "Name is required").max(60, "Name cannot exceed 60 characters");
const itemQuantity = z.string().trim().max(40, "Quantity cannot exceed 40 characters");


/** What goes on the list: from a recipe (with its id) or typed in by hand. */
export const addItemsSchema = z.object({
    items: z.array(z.object({
        name: itemName,
        quantity: itemQuantity.optional(),
        recipeId: objectId.optional(),
    }))
        .min(1, "Add at least one item")
        .max(30, "Add at most 30 items at a time"),
});


/** Tick an item off, or fix its name or amount. */
export const updateItemSchema = z.object({
    checked: z.boolean().optional(),
    name: itemName.optional(),
    quantity: itemQuantity.optional(),
}).refine(c => c.checked !== undefined || c.name !== undefined || c.quantity !== undefined, {
    message: "Change the item's tick, name or quantity",
});


export type AddItemsInput = z.infer<typeof addItemsSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
