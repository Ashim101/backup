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

    logger.info('RPA request received via POST (deprecated)', {
      request_id,
      rpa_id: ID,
      url: start_url,
      message: "POST endpoint is deprecated. Use job polling system."
    });

    // // COMMENTED OUT - Use job polling system instead
    // // Queue task to cluster (non-blocking - responds immediately)
    // executionInstance({
    //   startUrl: start_url,
    //   navigationSteps: navigation,
    //   flows,
    //   id: ID,
    //   request_id,
    //   name: Name,
    //   rpa_params: rpaParams
    // });

    // Respond with deprecation message
    res.status(200).json({
      success: true,
      message: "POST endpoint is deprecated. Please use job polling system.",
      data: {
        id: ID,
        request_id: request_id,
        status: "deprecated",
        message: "Use sumo-config to create jobs. The engine will poll and execute them automatically."
      }
    });
  }
);
