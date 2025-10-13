// src/middleware/validate.ts
import { Request, Response, NextFunction } from "express";
import { ZodSchema } from "zod";

export const validate = (schema: ZodSchema) => {
    return (req: Request, res: Response, next: NextFunction) => {
        try {
            console.log("Validating request body:", req.body);
            const data = schema.parse(req.body); // validate req.body
            req.body = data; // bind typed data
            next();
        } catch (err: any) {
            next(err); // pass validation errors to centralized error handler
        }
    };
};
