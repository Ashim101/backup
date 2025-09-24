import type { NextFunction, Request, Response } from "express";
import ErrorHandler from "../utils/ErrorHandler.js";

const Error = (err: any, req: Request, res: Response, next: NextFunction) => {
  err.statusCode = err.statusCode || 500;
  err.message = err.message || "Internal server error";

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
  if (err.name === "ZodError") {
    // Zod validation error
    return res.status(400).json({ error: err.errors });
  }

  res.status(err.statusCode).json({
    success: false,
    message: err.message,
  });
};
export default Error;
