import { Document, Schema, model, Types } from "mongoose";

export interface IComment extends Document {
  recipeId: Types.ObjectId;
  userId: Types.ObjectId;
  body: string;
  username: string;
  rating : number;
}

const CommentSchema = new Schema<IComment>(
  {
    recipeId: {
      type: Types.ObjectId,
      required: true,
      ref: "Recipe",
    },
    userId: {
      type: Types.ObjectId,
      required: true,
      ref: "User",
    },
    body: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
    },
    username: {
      type: String,
      required: true,
      trim: true,
    },
    rating : {
      type : Number,
      required : true,
      min : 1,
      max : 5
    }
  },
  { timestamps: true }
);

/**
 * Automatically format JSON response:
 * - rename recipeId → recipe
 * - rename userId → user
 * - replace _id with id
 * - remove __v
 */
CommentSchema.set("toJSON", {
  virtuals: true,
  transform: function (doc, ret: any) {
   
    ret.recipe = ret.recipeId;
    ret.user = ret.userId;

    delete ret.recipeId;
    delete ret.userId;
    return ret;
  },
});

const Comment = model<IComment>("Comment", CommentSchema);

export default Comment;
