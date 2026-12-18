import mongoose, { Model, Schema, Types } from "mongoose";


export interface IShoppingItem {
    _id: Types.ObjectId;
    name: string;
    quantity: string;
    /** The recipes it was added for; empty for items typed in by hand. */
    recipes: { id: Types.ObjectId; name: string }[];
    /** Bought, or already in the kitchen. */
    checked: boolean;
}

export interface IShoppingList {
    user: Types.ObjectId;
    items: Types.DocumentArray<IShoppingItem>;
}



const ShoppingItemSchema = new Schema<IShoppingItem>(
    {
        name: { type: String, required: true, trim: true, minlength: 1, maxlength: 60 },
        quantity: { type: String, trim: true, maxlength: 80, default: "" },
        recipes: {
            type: [{ _id: false, id: { type: Schema.Types.ObjectId, ref: "Recipe" }, name: String }],
            default: [],
        },
        checked: { type: Boolean, default: false },
    },
    { timestamps: { createdAt: true, updatedAt: false } }
);

// One list per user, kept apart from the User document, which is read on almost every request.
const ShoppingListSchema = new Schema<IShoppingList>(
    {
        user: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
        items: { type: [ShoppingItemSchema], default: [] },
    },
    { timestamps: true }
);



const ShoppingList: Model<IShoppingList> = mongoose.model<IShoppingList>("ShoppingList", ShoppingListSchema);

export default ShoppingList;
