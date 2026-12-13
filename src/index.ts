import dotenv from "dotenv";
dotenv.config();
import "@config/env";
import connectDB from "@config/db";
import app from "./app";


const PORT = process.env.PORT || 3000;

const start = async () => {
    await connectDB();
    app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT} in ${process.env.NODE_ENV} mode`);
    });
};

start();
