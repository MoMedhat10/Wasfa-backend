import { AuthUser } from "@shared/types/auth";



export { };

declare global {
    namespace Express {
        interface Request {
            user?: AuthUser
        }
    }
}
