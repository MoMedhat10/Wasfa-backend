import { UserType } from "@modules/auth/auth.tokens";



export { };

declare global {
    namespace Express {
        interface Request {
            user?: UserType
        }
    }
}