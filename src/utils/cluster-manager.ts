import { Cluster } from "puppeteer-cluster";
import logger from "./logger";
import { ExecuteRpaProps, getSteps } from "../services/execution-instance";
import { Page } from "puppeteer-core";
import { executeStep, getSelector } from "./execute-step";

let cluster: Cluster | null = null;
let initPromise: Promise<void> | null = null;

/**
 * Initialize cluster and define the task
 * The task defines what each worker should do with the data
 *
 */

export async function initialize<T>(): Promise<void> {
    // If already initialized, return immediately
    if (cluster) return;

    // If initialization is in progress, wait for it
    if (initPromise) return initPromise;

    // Start initialization

    const TASK_TIMEOUT = parseInt(process.env.TASK_TIMEOUT_MS || "300000"); // Default 5 minutes
    const PAGE_DEFAULT_TIMEOUT_MS = parseInt(
        process.env.PAGE_DEFAULT_TIMEOUT_MS || "60000"
    ); // Default 2 minutes
    const RETRY_DELAY_MS = parseInt(process.env.RETRY_DELAY_MS || "10000"); // Default 10 seconds
    const RETRY_LIMIT = parseInt(process.env.RETRY_LIMIT || "2"); // Default 2 retries
    logger.info("Cluster configuration", {
        maxConcurrency: process.env.CLUSTER_MAX_CONCURRENCY,
        taskTimeoutMs: TASK_TIMEOUT,
        pageDefaultTimeoutMs: PAGE_DEFAULT_TIMEOUT_MS,
        retryDelayMs: RETRY_DELAY_MS,
        retryLimit: RETRY_LIMIT,
    });
    initPromise = (async () => {
        logger.info(" Initializing cluster...");

        cluster = await Cluster.launch({
            concurrency: Cluster.CONCURRENCY_CONTEXT,
            maxConcurrency: parseInt(process.env.CLUSTER_MAX_CONCURRENCY || "1"),
            // maxConcurrency: 1,
            puppeteerOptions: {
                headless: false,
                executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
                args: [
                    "--no-sandbox",
                    "--disable-setuid-sandbox",
                    "--disable-gpu",
                    "--disable-dev-shm-usage",
                ],
            },
            timeout: TASK_TIMEOUT, // 30 seconds per task
            retryLimit: RETRY_LIMIT,
            retryDelay: RETRY_DELAY_MS,
        });

        // Define the task that each worker will execute
        // await cluster.task(taskHandler);
        await cluster.task(
            async ({ page, data }: { page: Page; data: ExecuteRpaProps }) => {
                logger.info("Task started", {
                    request_id: data.request_id,
                    rpa_id: data.id,
                    url: data.startUrl,
                });

                // Setup page
                await page.setViewport({
                    width: 1440,
                    height: 900,
                });

                page.setDefaultTimeout(60000); // 120 seconds

                // Navigate to start URL
                await page.goto(data.startUrl, { waitUntil: "networkidle2" });

                // Get ordered steps
                const steps = getSteps(data.navigationSteps, data.flows);
                logger.info("Ordered steps retrieved", { steps });

                // Execute each step
                for (const step of steps) {
                    try {
                        await executeStep({
                            page,
                            step,
                            data: {
                                id: data.id,
                                request_id: data.request_id,
                                startUrl: data.startUrl,
                            },
                            pageDefaultTimeoutMs: PAGE_DEFAULT_TIMEOUT_MS,
                        });

                        if (step.wait_for) {
                            const sel = getSelector(step, "wait_for");
                            await page.waitForSelector(sel);
                        }
                    } catch (err: any) {
                        logger.error("Step failed - executing error handler", {
                            request_id: data.request_id,
                            rpa_id: data.id,
                            step_name: step.Name,
                            action: step.action,
                            selector_type: step.selector_type,
                            selector: step.selector,
                            error: err?.message,
                        });

                        // Execute ERROR_HANDLE step (e.g., logout)
                        const errorHandleStep = data.navigationSteps.find(
                            (s) => s.action === "ERROR_HANDLE"
                        );
                        if (errorHandleStep) {
                            try {
                                logger.info("Executing error handler step", {
                                    request_id: data.request_id,
                                    rpa_id: data.id,
                                    error_handler: errorHandleStep.Name,
                                    error_handler_selector: errorHandleStep.selector,
                                    selector_type: errorHandleStep.selector_type,
                                });
                                const selector = getSelector(errorHandleStep, "selector");
                                // logger.info(`Waiting for selector ${selector} in error handler`, {
                                //     request_id: data.request_id,
                                //     rpa_id: data.id,
                                //     error_handler: errorHandleStep.Name
                                // });
                                const clickItem = await page.waitForSelector(selector);

                                if (!clickItem) {
                                    logger.warn("Error handler selector not found on page", {
                                        request_id: data.request_id,
                                        rpa_id: data.id,
                                        error_handler: errorHandleStep.Name,
                                        selector: selector,
                                    });
                                    return; // Exit gracefully
                                }

                                await clickItem.click();

                                logger.info("Error handler executed successfully", {
                                    request_id: data.request_id,
                                    rpa_id: data.id,
                                    error_handler: errorHandleStep.Name,
                                });

                                // Try to wait for network idle after click
                                // try {
                                await page.waitForNetworkIdle({ idleTime: 500 });
                                // } catch (networkErr) {
                                //     logger.warn('Network idle failed after error handler click', {
                                //         request_id: data.request_id,
                                //         rpa_id: data.id
                                //     });
                                // }
                            } catch (logoutErr: any) {
                                logger.warn("Error handler failed to execute", {
                                    request_id: data.request_id,
                                    rpa_id: data.id,
                                    error: logoutErr?.message,
                                });
                            }
                        } else {
                            logger.warn("No ERROR_HANDLE step found", {
                                request_id: data.request_id,
                                rpa_id: data.id,
                            });
                        }

                        throw err; // Rethrow to mark task as failed
                    }

                }

                // await wait(5000);
            }
        );

        cluster.on("taskerror", (err, data: ExecuteRpaProps, willRetry) => {
            if (willRetry) {
                logger.warn(
                    "--------------------------------------Task failed, retrying",
                    {
                        request_id: data.request_id,
                        rpa_id: data.id,
                        error: err?.message,
                        // step_name: data.step.
                        retry: willRetry,
                    }
                );
            } else {
                logger.error("Task failed", {
                    request_id: data.request_id,
                    rpa_id: data.id,
                    error: err?.message,
                });
            }
        });

        logger.info(" Cluster ready");
    })();

    await initPromise;
    initPromise = null;
}

/**
 * Queue data for processing
 * This adds the data to the cluster's task queue
 */
export async function queue<T>(data: T): Promise<void> {
    if (!cluster) throw new Error("Cluster not initialized");
    await cluster.queue(data);
}

/**
 * Wait for all queued tasks to complete
 */
export async function idle(): Promise<void> {
    if (!cluster) return;
    await cluster.idle();
}

/**
 * Close cluster
 */
export async function close(): Promise<void> {
    if (cluster) {
        await cluster.close();
        cluster = null;
        logger.info(" Cluster closed");
    }
}
