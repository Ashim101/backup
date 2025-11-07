import { Request, Response, NextFunction } from "express";
import { randomUUID } from "crypto";

/**
 * Middleware to assign a unique request_id to each incoming request
 * The request_id is stored in req.body.request_id
 */
export default function requestIdMiddleware(req: Request, res: Response, next: NextFunction) {
    // Generate a random UUID for this request
    const request_id = randomUUID();

    // Add request_id to the request body
    if (!req.body) {
        req.body = {};
    }
    req.body.request_id = request_id;

    // // Optionally add to response headers for tracking
    // res.setHeader('X-Request-ID', request_id);

    next();
}
