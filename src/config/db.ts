import mongoose from "mongoose";
import { logger } from "@shared/utils/logger";


const connectDB = async () => {
    try {
        await mongoose.connect(process.env.DB_URI! );
        logger.info("MongoDB connected");
    } catch (error) {
        logger.fatal({ err: error }, "MongoDB connection error");
        process.exit(1);
    }
};

export default connectDB;
