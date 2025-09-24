import type { NextFunction, Request, Response } from "express";
import catchAsync from "../utils/catchAssyncError.js";

export const executeRPA = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const { rpa_id } = req.params;
  }
);
