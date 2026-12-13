import dotenv from "dotenv";
dotenv.config();
import "@config/env";
import connectDB from "@config/db";
import app from "./app";
import { logger } from "@shared/utils/logger";


const PORT = process.env.PORT || 3000;

const start = async () => {
    await connectDB();
    app.listen(PORT, () => {
        logger.info({ port: PORT, env: process.env.NODE_ENV }, "Server is running");
    });
};

start();
