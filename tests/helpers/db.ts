/**
 * A throwaway MongoDB for tests that need the database.
 *
 * Call useTestDb() once at the top of a test file (outside any describe):
 *   - before the file's tests: starts an in-memory MongoDB and connects Mongoose to it
 *   - after EACH test: deletes every document, so tests never see each other's data
 *   - after the file's tests: disconnects and stops the server
 *
 * Unit test files don't call it, so they stay fast and need no database at all.
 * The real DB_URI is never used: Mongoose only ever connects to the in-memory server.
 */
import { afterAll, afterEach, beforeAll } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

export function useTestDb() {
    let server: MongoMemoryServer | undefined;

    beforeAll(async () => {
        server = await MongoMemoryServer.create();
        await mongoose.connect(server.getUri());
        // Build the indexes now (unique email, token TTL…) so tests that rely on them
        // don't race Mongoose's background index build.
        await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    });

    afterEach(async () => {
        const collections = Object.values(mongoose.connection.collections);
        await Promise.all(collections.map((collection) => collection.deleteMany({})));
    });

    afterAll(async () => {
        await mongoose.disconnect();
        await server?.stop();
    });
}
