// controllers/execute-rpa-controller.ts
import type { NextFunction, Request, Response } from "express";
import catchAsync from "../utils/catchAssyncError.js";
import type { rpa } from "../dto/execute-rpa-dto.js";
import { executionQueue } from "../utils/execution-queue.js";
import logger from "../utils/logger.js";

export const executeRPA = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const rpaData: rpa = req.body.rpa;
    const { ID, start_url, flows, navigation } = rpaData;

    logger.info(`📥 Received RPA request: ${ID}`);

    // Add task to queue
    executionQueue.enqueue({
      id: ID,
      startUrl: start_url,
      navigation: navigation,
      flows: flows
    });

    // Get queue status
    const status = executionQueue.getStatus();

    // Respond immediately
    res.status(200).json({
      success: true,
      message: "RPA task queued successfully",
      data: {
        id: ID,
        queuePosition: status.queueSize,
        activeExecutions: status.activeExecutions,
        availableSlots: status.availableSlots
      }
    });
  }
);
