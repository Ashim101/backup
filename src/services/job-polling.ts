import logger from "../utils/logger";
import { queue as clusterQueue, initialize } from "../utils/cluster-manager";
import axios from "axios";
import type { newRpa } from "../dto/execute-rpa-dto";

// Helper function to get config (evaluates at runtime, not import time)
const getConfig = () => ({
  SUMO_CONFIG_URL:
    process.env.SUMO_CONFIG_URL || "https://sumo-config.raralabs.dev",
  POLLING_INTERVAL_MS: Number(process.env.POLLING_INTERVAL_MS) || 60000, // 1 minute
});

interface Job {
  id: string; // This is the job ID
  rpa_id: string;
  status: string;
  execute_at: string;
  logs?: string;
  rpa: newRpa;
}

interface JobsResponse {
  data: Job[];
  error: boolean;
  message?: string;
}

/**
 * Retry helper with exponential backoff
 */
async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  maxRetries: number = 3,
  initialDelayMs: number = 1000,
  context: string = "operation"
): Promise<T> {
  let lastError: any;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;

      // Check if it's a retryable error (network/DNS errors)
      const isRetryable =
        error.code === "EAI_AGAIN" ||
        error.code === "ENOTFOUND" ||
        error.code === "ETIMEDOUT" ||
        error.code === "ECONNREFUSED" ||
        error.code === "ECONNRESET" ||
        error.message?.includes("getaddrinfo");

      if (!isRetryable || attempt === maxRetries) {
        // Not retryable or max retries reached
        throw error;
      }

      // Calculate delay with exponential backoff
      const delay = initialDelayMs * Math.pow(2, attempt);
      logger.warn(`${context} failed, retrying in ${delay}ms`, {
        attempt: attempt + 1,
        maxRetries,
        error: error.message,
        errorCode: error.code,
      });

      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError;
}

/**
 * Update job status on sumo-config
 */
export async function updateJobStatus(
  jobId: string,
  status: string,
  logs?: string
) {
  const { SUMO_CONFIG_URL } = getConfig();
  try {
    await retryWithBackoff(
      async () => {
        await axios.put(`${SUMO_CONFIG_URL}/rpa/jobs/${jobId}/status`, {
          logs: logs || "",
          status: status,
        });
      },
      3, // max 3 retries
      1000, // start with 1 second delay
      `Update job status (${jobId})`
    );
    logger.info("Job status updated", { jobId, status });
  } catch (error: any) {
    logger.error("Failed to update job status", {
      jobId,
      status,
      error: error?.message,
    });
  }
}

/**
 * Poll for jobs and enqueue them
 */
async function pollJobs() {
  const { SUMO_CONFIG_URL } = getConfig();
  try {
    const response = await retryWithBackoff(
      async () => {
        return await axios.get<JobsResponse>(
          `${SUMO_CONFIG_URL}/rpa/jobs/details`,
          {
            timeout: 10000, // 10 second timeout for API call
          }
        );
      },
      3, // max 3 retries
      2000, // start with 2 second delay
      "Poll jobs"
    );

    const jobs = response.data.data || [];

    if (jobs.length === 0) {
      logger.info("No jobs to process");
      return;
    }

    logger.info("Fetched jobs from sumo-config", { jobs: jobs });

    // Initialize cluster if not already done
    await initialize();

    // Enqueue each job
    for (const job of jobs) {
      // Update status to RUNNING
      await updateJobStatus(job.id, "RUNNING");

      // Enqueue the job (don't wait for completion)
      await clusterQueue({
        id: job.rpa.id,
        startUrl: job.rpa.start_url,
        navigationSteps: job.rpa.navigation,
        flows: job.rpa.flows,
        request_id: job.id, // Use job ID as request ID
        name: job.rpa.slug,

        rpa_params: job.rpa.rpa_params, // Pass rpa_params from API
        jobId: job.id, // Pass job ID for status updates
      });

      logger.info("Job enqueued and status updated to RUNNING", {
        jobId: job.id,
        rpa_name: job.rpa.name,
      });
    }
  } catch (error: any) {
    logger.error("Failed to poll jobs", { error: error?.message });
  }
}

/**
 * Start job polling
 */
export function startJobPolling() {
  const { SUMO_CONFIG_URL, POLLING_INTERVAL_MS } = getConfig();
  logger.info("Job polling started", {
    interval: `${POLLING_INTERVAL_MS / 1000}s`,
    url: `${SUMO_CONFIG_URL}/rpa/jobs/details`,
  });

  // Poll immediately
  pollJobs();

  // Poll every minute
  setInterval(pollJobs, POLLING_INTERVAL_MS);
}
