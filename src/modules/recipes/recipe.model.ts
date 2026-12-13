import { Document, Schema, model } from "mongoose";

export type LevelType = "Easy" | "Intermediate" | "Hard"

export interface IRecipe extends Document {
    name: string;
    image: {
        url: string,
        public_id: string
    }
    description: string;
    ingredients: string[];
    instructions: string[];
    cookTime: number,
    servings: number,
    level: LevelType,
    premium: boolean,
}



const RecipeMongooseSchema = new Schema<IRecipe>(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            minlength: 2,
            maxlength: 20,
        },
        image: {
            url: { type: String, required: true },
            public_id: { type: String, required: true },
        },
        description: {
            type: String,
            required: true,
            trim: true,
            minlength: 5,
            maxlength: 100,
        },
        ingredients: { type: [String], required: true },
        instructions: { type: [String], required: true },
        cookTime: { type: Number, required: true },
        servings: { type: Number, required: true },
        level: {
            type: String,
            enum: ["Easy", "Intermediate", "Hard"],
            required: true,
            default: "Easy",
        },
        premium: { type: Boolean, required: true, default: false },
    },
    { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);



RecipeMongooseSchema.virtual("comments", {
    ref: "Comment",
    localField: "_id",
    foreignField: "recipeId",
});





const Recipe = model<IRecipe>("Recipe", RecipeMongooseSchema);


export default Recipe
