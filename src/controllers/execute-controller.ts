// controllers/execute-rpa-controller.ts
import type { NextFunction, Request, Response } from "express";
import catchAsync from "../utils/catchAssyncError.js";
import type { rpa } from "../dto/execute-rpa-dto.js";
import logger from "../utils/logger.js";
import executionInstance from "../services/execution-instance.js";

export const executeRPA = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const rpaData: rpa = req.body.rpa;
    const { ID, start_url, flows, navigation } = rpaData;

    logger.info(`📥 Received RPA request: ${ID}`);

    // Queue task to cluster (non-blocking - responds immediately)
    await executionInstance(start_url, navigation, flows, ID);

    // Respond immediately with acceptance
    res.status(200).json({
      success: true,
      message: "RPA task queued successfully",
      data: {
        id: ID,
        status: "queued",
        message: "Task is being processed by the cluster"
      }
    });
  }
);
