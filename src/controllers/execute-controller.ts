import type { NextFunction, Request, Response } from "express";
import catchAsync from "../utils/catchAssyncError.js";
import type { ExecuteRpaDto, rpa } from "../dto/execute-rpa-dto.js";
import { success } from "zod";



export const executeRPA = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {

    // Here you can add your RPA execution logic
    const rpaData: rpa = req.body.rpa;

    res.status(200).json({
      success: true,
      message: rpaData.ID


    });
  }
);
