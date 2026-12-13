/**
 * An expected failure with an HTTP status, thrown by services and turned into a
 * response by errorHandler as `{ message, ...body }`.
 */
export class HttpError extends Error {
    constructor(
        public readonly status: number,
        message: string,
        public readonly body: Record<string, unknown> = {},
    ) {
        super(message);
        this.name = "HttpError";
    }
}
