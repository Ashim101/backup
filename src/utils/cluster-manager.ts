import { Cluster } from "puppeteer-cluster";
import logger from "./logger";
import { ExecuteRpaProps, getSteps, getSubFlowSteps } from "../services/execution-instance";
import { Page } from "puppeteer-core";
import { executeStep, getSelector } from "./execute-step";
import { rpa } from "../dto/execute-rpa-dto";
import { wait } from "./wait-function";

let cluster: Cluster | null = null;
let initPromise: Promise<void> | null = null;

/**
 * Handle LOOP step execution
 * Simple implementation: iterate and execute sub-flow
 */
async function handleLoopStep(
    page: Page,
    step: rpa["navigation"][0],
    data: ExecuteRpaProps,
    pageDefaultTimeoutMs: number
): Promise<void> {
    const loopConfig = step.loop_config;
    if (!loopConfig) {
        throw new Error("LOOP step missing loop_config");
    }

    const { from_id, to_id, loop_type } = loopConfig;

    // Get sub-flow steps
    const subFlowSteps = getSubFlowSteps(data.navigationSteps, data.flows, from_id, to_id);

    logger.info("LOOP step started", {
        request_id: data.request_id,
        rpa_id: data.id,
        loop_type,
        from_id,
        to_id,
        sub_flow_steps: subFlowSteps.length
    });

    if (loop_type === "CUSTOM") {
        // CUSTOM: Iterate through custom values
        const values = loopConfig.loop_type_custom || [];

        for (let i = 0; i < values.length; i++) {
            logger.info(`Loop iteration ${i + 1}/${values.length}`, {
                request_id: data.request_id,
                value: values[i]
            });

            // Track current page within loop (may change with NEW_TAB)
            let loopCurrentPage = page;
            const loopPageStack: Page[] = [page];

            // Execute sub-flow for this iteration
            for (let j = 0; j < subFlowSteps.length; j++) {
                const subStep = subFlowSteps[j];

                // Handle NEW_TAB within loop
                if (subStep.action === "NEW_TAB") {
                    // For first step, use custom selector value with proper formatting
                    let actualSelector: string;
                    if (j === 0) {
                        // Create modified step with custom selector to get proper formatting
                        const modifiedStep = { ...subStep, selector: values[i] };
                        actualSelector = getSelector(modifiedStep, "selector");
                    } else {
                        actualSelector = getSelector(subStep, "selector");
                    }

                    logger.info("NEW_TAB: Opening new tab in loop", {
                        request_id: data.request_id,
                        iteration: i + 1,
                        selector: actualSelector,
                        selector_type: subStep.selector_type
                    });

                    await loopCurrentPage.waitForSelector(actualSelector);

                    const newPagePromise = new Promise<Page>((resolve) =>
                        loopCurrentPage.browser().once('targetcreated', async target => {
                            const newPage = await target.page();
                            if (newPage) resolve(newPage);
                        })
                    );

                    await loopCurrentPage.click(actualSelector, { button: 'middle' });
                    const newPage = await newPagePromise;
                    loopPageStack.push(newPage);
                    loopCurrentPage = newPage;
                    await loopCurrentPage.bringToFront();

                    logger.info("NEW_TAB in loop: Switched to new tab", {
                        request_id: data.request_id,
                        step_name: subStep.Name,
                        iteration: i + 1
                    });
                }
                // Handle CLOSE_TAB within loop
                else if (subStep.action === "CLOSE_TAB") {
                    // await wait(10000)
                    await loopCurrentPage.close();
                    loopPageStack.pop();
                    if (loopPageStack.length > 0) {
                        loopCurrentPage = loopPageStack[loopPageStack.length - 1];
                        await loopCurrentPage.bringToFront();
                        logger.info("CLOSE_TAB in loop: Returned to previous tab", {
                            request_id: data.request_id,
                            step_name: subStep.Name,
                            iteration: i + 1
                        });
                    }
                }
                // Regular step execution
                else {
                    // For the first step (from step), use the custom selector value
                    if (j === 0) {
                        const modifiedStep = { ...subStep, selector: values[i] };
                        await executeStep({
                            page: loopCurrentPage,
                            step: modifiedStep,
                            data: {
                                id: data.id,
                                request_id: data.request_id,
                                startUrl: data.startUrl,
                                name: data.name
                            },
                            pageDefaultTimeoutMs,
                        });
                    } else {
                        await executeStep({
                            page: loopCurrentPage,
                            step: subStep,
                            data: {
                                id: data.id,
                                request_id: data.request_id,
                                startUrl: data.startUrl,
                                name: data.name
                            },
                            pageDefaultTimeoutMs,
                        });
                    }
                }
            }
        }
    } else if (loop_type === "SELECTOR") {
        // SELECTOR: Iterate through DOM elements
        const selector = loopConfig.loop_type_selector;
        if (!selector) {
            throw new Error("SELECTOR loop missing loop_type_selector");
        }

        const elements = await page.$$(selector);
        logger.info(`Found ${elements.length} elements for SELECTOR loop`, {
            request_id: data.request_id,
            selector
        });

        for (let i = 0; i < elements.length; i++) {
            logger.info(`Loop iteration ${i + 1}/${elements.length}`, {
                request_id: data.request_id,
                selector,
                elementIndex: i
            });

            // Track current page within loop (may change with NEW_TAB)
            let loopCurrentPage = page;
            const loopPageStack: Page[] = [page];

            // Execute sub-flow for this iteration
            for (let j = 0; j < subFlowSteps.length; j++) {
                const subStep = subFlowSteps[j];

                // Handle NEW_TAB within loop
                if (subStep.action === "NEW_TAB") {
                    const sel = getSelector(subStep, "selector");
                    // For first step, use indexed selector
                    // const actualSelector = j === 0 ? `${selector}:nth-of-type(${i + 1})` : sel;
                    const actualSelector = sel;
                    await loopCurrentPage.waitForSelector(actualSelector, { timeout: pageDefaultTimeoutMs });

                    const newPagePromise = new Promise<Page>((resolve) =>
                        loopCurrentPage.browser().once('targetcreated', async target => {
                            const newPage = await target.page();
                            if (newPage) resolve(newPage);
                        })
                    );

                    await loopCurrentPage.click(actualSelector, { button: 'middle' });
                    const newPage = await newPagePromise;
                    loopPageStack.push(newPage);
                    loopCurrentPage = newPage;
                    await loopCurrentPage.bringToFront();
                    await wait(1000); // Small wait after tab switch

                    logger.info("NEW_TAB in loop: Switched to new tab", {
                        request_id: data.request_id,
                        step_name: subStep.Name,
                        iteration: i + 1
                    });
                }
                // Handle CLOSE_TAB within loop
                else if (subStep.action === "CLOSE_TAB") {
                    await loopCurrentPage.close();
                    loopPageStack.pop();
                    if (loopPageStack.length > 0) {
                        loopCurrentPage = loopPageStack[loopPageStack.length - 1];
                        await loopCurrentPage.bringToFront();
                        await wait(1000); // Small wait after tab switch
                        logger.info("CLOSE_TAB in loop: Returned to previous tab", {
                            request_id: data.request_id,
                            step_name: subStep.Name,
                            iteration: i + 1
                        });
                    }
                }
                // Regular step execution
                else {
                    // For the first step (from step), use the indexed element
                    if (j === 0) {
                        // const modifiedStep = { ...subStep, selector: `${selector}:nth-of-type(${i + 1})` };
                        const modifiedStep = { ...subStep, selector: `${selector}` };
                        await executeStep({
                            page: loopCurrentPage,
                            step: modifiedStep,
                            data: {
                                id: data.id,
                                request_id: data.request_id,
                                startUrl: data.startUrl,
                                name: data.name
                            },
                            pageDefaultTimeoutMs,
                        });
                    } else {
                        await executeStep({
                            page: loopCurrentPage,
                            step: subStep,
                            data: {
                                id: data.id,
                                request_id: data.request_id,
                                startUrl: data.startUrl,
                                name: data.name
                            },
                            pageDefaultTimeoutMs,
                        });
                    }
                }
            }
        }
    }

    logger.info("LOOP step completed", {
        request_id: data.request_id,
        rpa_id: data.id
    });
}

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
    const PROTOCOL_TIMEOUT_MS = parseInt(process.env.PROTOCOL_TIMEOUT_MS || "300000"); // Default 5 minutes
    const RETRY_DELAY_MS = parseInt(process.env.RETRY_DELAY_MS || "10000"); // Default 10 seconds
    const RETRY_LIMIT = parseInt(process.env.RETRY_LIMIT || "2"); // Default 2 retries
    logger.info("Cluster configuration", {
        maxConcurrency: process.env.CLUSTER_MAX_CONCURRENCY,
        taskTimeoutMs: TASK_TIMEOUT,
        pageDefaultTimeoutMs: PAGE_DEFAULT_TIMEOUT_MS,
        protocolTimeoutMs: PROTOCOL_TIMEOUT_MS,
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
                headless: true,
                executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
                ignoreHTTPSErrors: true, // Bypass SSL certificate errors
                protocolTimeout: PROTOCOL_TIMEOUT_MS, // Increase protocol timeout
                args: [
                    "--no-sandbox",
                    "--disable-setuid-sandbox",
                    "--disable-gpu",
                    "--disable-dev-shm-usage",
                    "--ignore-certificate-errors", // Ignore SSL certificate errors
                    "--ignore-certificate-errors-spki-list",
                    // Stealth mode arguments to avoid detection
                    "--disable-blink-features=AutomationControlled",
                    "--disable-features=IsolateOrigins,site-per-process",
                    // "--window-size=1440,900",
                    "--user-agent=Mozilla/5.0 (X11; \Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                ],
                ignoreDefaultArgs: ["--enable-automation"],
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

                page.setDefaultTimeout(PAGE_DEFAULT_TIMEOUT_MS); // 120 seconds

                // Navigate to start URL
                await page.goto(data.startUrl, { waitUntil: "networkidle2" });

                // Get ordered steps
                const steps = getSteps(data.navigationSteps, data.flows);
                logger.info("Ordered steps retrieved", { steps });

                // Track current page (may change with NEW_TAB)
                let currentPage = page;
                const pageStack: Page[] = [page]; // Stack to track page history

                // Execute each step
                for (const step of steps) {
                    try {
                        // Handle NEW_TAB action specially
                        if (step.action === "NEW_TAB") {
                            const sel = getSelector(step, "selector");
                            await currentPage.waitForSelector(sel);

                            // Listen for new tab
                            const newPagePromise = new Promise<Page>((resolve) =>
                                currentPage.browser().once('targetcreated', async target => {
                                    const newPage = await target.page();
                                    if (newPage) resolve(newPage);
                                })
                            );



                            // Ctrl+Click to open in new tab
                            await currentPage.click(sel, { button: 'middle' });

                            // Wait for new page and switch to it
                            const newPage = await newPagePromise;
                            pageStack.push(newPage); // Track in stack
                            currentPage = newPage;
                            await currentPage.bringToFront();

                            logger.info("NEW_TAB: Switched to new tab", {
                                request_id: data.request_id,
                                step_name: step.Name
                            });
                        }
                        // Handle CLOSE_TAB action specially
                        else if (step.action === "CLOSE_TAB") {
                            await currentPage.close();

                            // Remove closed page from stack
                            pageStack.pop();

                            // Switch to previous page
                            if (pageStack.length > 0) {
                                currentPage = pageStack[pageStack.length - 1];
                                await currentPage.bringToFront();

                                logger.info("CLOSE_TAB: Closed tab and returned to previous", {
                                    request_id: data.request_id,
                                    step_name: step.Name
                                });
                            }
                        }
                        // Handle LOOP action specially
                        else if (step.action === "LOOP") {
                            await handleLoopStep(currentPage, step, data, PAGE_DEFAULT_TIMEOUT_MS);
                        } else {
                            await executeStep({
                                page: currentPage,
                                step,
                                data: {
                                    id: data.id,
                                    request_id: data.request_id,
                                    startUrl: data.startUrl,
                                    name: data.name

                                },
                                pageDefaultTimeoutMs: PAGE_DEFAULT_TIMEOUT_MS,
                            });
                        }

                        if (step.wait_for) {
                            const sel = getSelector(step, "wait_for");
                            await currentPage.waitForSelector(sel);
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
                                const clickItem = await currentPage.waitForSelector(selector);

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
                                await currentPage.waitForNetworkIdle({ idleTime: 500 });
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

                await wait(5000);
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
