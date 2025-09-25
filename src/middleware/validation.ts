// src/middleware/validate.ts
import { Request, Response, NextFunction } from "express";
import { ZodError, ZodSchema } from "zod";

export const validate = (schema: ZodSchema) => {
    return (req: Request, res: Response, next: NextFunction) => {
        try {
            const data = schema.parse(req.body); // validate req.body
            req.body = data; // bind typed data
            next();
        } catch (err: any) {
            next(err); // pass validation errors to centralized error handler
        }
    };
};
