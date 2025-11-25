// controllers/execute-rpa-controller.ts
import type { NextFunction, Request, Response } from "express";
import catchAsync from "../utils/catchAssyncError";
import type { rpa, RpaParams } from "../dto/execute-rpa-dto";
import logger from "../utils/logger";
import executionInstance from "../services/execution-instance";

export const executeRPA = catchAsync(
  async (req: Request, res: Response, next: NextFunction) => {
    const rpaData: rpa = req.body.rpa;
    const rpaParams = req.body.rpa_params as RpaParams[];
    const request_id = req.body.request_id;
    const { ID, start_url, flows, navigation, Name, } = rpaData;

    logger.info('RPA request received', {
      request_id,
      rpa_id: ID,
      url: start_url,
      rpaParams
    });
    // logger.info('RPA request received', {
    //   // request_id,
    //   // rpa_id: ID,
    //   // url: start_url,
    //   // rpa: 
    //   rpaData
    // });






    // Queue task to cluster (non-blocking - responds immediately)
    executionInstance({
      startUrl: start_url,
      navigationSteps: navigation,
      flows,
      id: ID,
      request_id,
      name: Name,
      rpa_params: rpaParams

    });
    // Respond immediately with acceptance
    res.status(200).json({
      success: true,
      message: "RPA task queued successfully",
      data: {
        id: ID,
        request_id: request_id,
        status: "queued",
        message: "Task is being processed by the cluster"
      }
    });
  }
);
