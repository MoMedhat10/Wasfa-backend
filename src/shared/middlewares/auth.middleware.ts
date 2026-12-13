import jwt from "jsonwebtoken";
import { Request, Response, NextFunction } from "express";
import { UserType } from "@modules/auth/auth.tokens"




export const protectedRoute = (req: Request , res: Response , next: NextFunction) => {

    const accessToken = req.headers["authorization"] ;

    if (!accessToken || !accessToken.startsWith("Bearer ")) {
        return res.status(401).json({ message: "No token provided, access denied" });
    }

    const token = accessToken.split(" ")[1];

    try{
        const decodedPayLoad = jwt.verify(token! , process.env.TOKENS_SECRET_KEY!) as UserType ;
        req.user = decodedPayLoad;
        return next();
    }
    catch {
        console.log("invalid token error MIDDLEWARE");
        res.status(401).json({message: "invalid token , access denied."});
        return 
    }
}


/**
 * For public routes whose answer depends on who is asking: sets req.user when a
 * Bearer token is sent, and lets anonymous requests through. A bad or expired
 * token still gets a 401, so the client refreshes it and retries rather than
 * being served the anonymous answer.
 */
export const optionalUser = (req: Request, res: Response, next: NextFunction) => {
    if (!req.headers["authorization"]) return next();
    return protectedRoute(req, res, next);
}


export const adminRoute = (req: Request , res: Response , next: NextFunction) => {

     protectedRoute(req , res , () => {

        if (!req.user || !req.user.isAdmin) {
            return res.status(403).json({ message: " admins only, Access denied" });
        }
        return next();
     
    })
}


 

