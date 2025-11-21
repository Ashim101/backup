import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import logger from "../utils/logger";
const Error = (err: any, req: Request, res: Response, next: NextFunction) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || "Internal server error";

  //wrong mongodb id
  // if (err.name === "CastError") {
  //   const message = `Resource not found. Invalid: ${err.path} `;
  //   err = new ErrorHandler(400, message);
  // }

  //Duplicate key error

  // if (err.statusCode === 11000) {
  //   const message = `Duplicate ${Object.keys(err.keyValue)} entered`;
  //   err = new ErrorHandler(400, message);
  // }

  //wrong jwt token

  // if (err.name === "JsonWebTokenError") {
  //   const message = "Json web token is invalid . Try again";
  //   err = new ErrorHandler(400, message);
  // }

  //jwt expire

  // if (err.name === "TokenExpiredError") {
  //   const message = "Json web token is expired. Try again";
  //   err = new ErrorHandler(400, message);
  // }
  // Handle Zod validation errors
  if (err instanceof ZodError) {
    statusCode = 400;
    message = "Validation error: " + err.issues.map(issue => issue.message).join(", ");

    // Log detailed validation errors with field paths
    logger.error("Validation error details:", {
      issues: err.issues.map(issue => ({
        path: issue.path.join('.'),
        message: issue.message,
        code: issue.code,
        received: (issue as any).received
      }))
    });
  }

  console.log("fromm error handler ")
  logger.error(message)

  res.status(statusCode).json({
    success: false,
    error: message,

  });
};
export default Error;
