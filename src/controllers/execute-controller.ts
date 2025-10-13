import type { NextFunction, Request, Response } from "express";
import catchAsync from "../utils/catchAssyncError.js";
import type { rpa } from "../dto/execute-rpa-dto.js";
import executionInstance from "../services/execution-instance.js";
import logger from "../utils/logger.js";



export const executeRPA = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {

    console.log("reached here")

    logger.info(req.body);

    // Here you can add your RPA execution logic
    const rpaData: rpa = req.body.rpa;
    const startUrl = rpaData.start_url;
    const flows = rpaData.flows;
    const navigationSteps = rpaData.navigation;
    await executionInstance(startUrl, navigationSteps, flows);
    res.status(200).json({
      success: true,
      data: rpaData.ID
    });
  }
);
