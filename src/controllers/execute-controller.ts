import type { NextFunction, Request, Response } from "express";
import catchAsync from "../utils/catchAssyncError.js";
import type { ExecuteRpaDto } from "../dto/execute-rpa-dto.js";
import { success } from "zod";



export const executeRPA = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    console.log("RPA Execution started for ID:", req.params.id);

    // Here you can add your RPA execution logic
    const rpaData: ExecuteRpaDto = req.body.rpa;

    res.status(200).json({
      success: true,
      message: rpaData.rpa.ID


    });
  }
);
