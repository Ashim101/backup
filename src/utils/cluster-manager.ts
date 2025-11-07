import { Cluster } from "puppeteer-cluster";
import logger from "./logger";
import { ExecuteRpaProps, getSteps } from "../services/execution-instance";
import path from "path";
import fs from "fs";
import { rpa } from "../dto/execute-rpa-dto";
import { Page } from "puppeteer-core";
import XLSX from "xlsx";
import { uploadFileToFTP } from "./ftp-client";
import { solveCaptcha } from "./gemini";
import { wait } from "./wait-function";

let cluster: Cluster | null = null;
let initPromise: Promise<void> | null = null;

/**
 * Initialize cluster and define the task
 * The task defines what each worker should do with the data
 *
 */

type fields = "selector" | "wait_for" | "captcha_selector";

const getSelector = (step: rpa["navigation"][0], field: fields) => {
    if (field === "selector") {
        if (step.selector_type === "XPATH") {
            // XPath should not be modified
            return step.selector.startsWith("xpath=")
                ? step.selector
                : `xpath=${step.selector}`;
        } else if (step.selector_type === "ID") {
            return `#${step.selector}`;
        } else if (step.selector_type === "CLASS") {
            return `.${step.selector}`;
        } else {
            // Fallback: return as-is
            return step.selector;
        }
    } else if (field === "wait_for") {
        return step.wait_for?.startsWith("xpath=")
            ? step.wait_for
            : `xpath=${step.wait_for}`;
    } else if (field === "captcha_selector") {
        return step.captcha_selector?.startsWith("xpath=")
            ? step.captcha_selector
            : `xpath=${step.captcha_selector}`;
    }
    return "";
};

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

                // Execute each step
                for (const step of steps) {
                    const sel = getSelector(step, "selector");

                    try {
                        switch (step.action) {
                            case "CLICK":
                                await page.waitForNetworkIdle({ idleTime: 500 });
                                await page.waitForSelector(sel);
                                await page.click(sel);
                                await page.waitForNetworkIdle({ idleTime: 500 });
                                break;
                            case "INPUT":
                                await page.waitForNetworkIdle({ idleTime: 500 });
                                await page.waitForSelector(sel);
                                await page.type(sel, step.value);
                                await page.waitForNetworkIdle({ idleTime: 500 });
                                break;
                            case "HOVER":
                                await page.waitForSelector(sel);
                                await page.hover(sel);
                                break;
                            case "SCROLL":
                                await page.evaluate(
                                    `document.querySelector('${sel}')?.scrollIntoView()`
                                );
                                break;
                            case "WAIT":
                                await new Promise((r) =>
                                    setTimeout(r, parseInt(step.value) || 1000)
                                );
                                break;

                            case "SELECT":
                                await page.waitForSelector(sel);
                                await page.select(sel, step.value);
                                break;
                            case "SCRAPE":
                                await page.waitForSelector(sel);

                                if (step.scrape_type === "INNER_TEXT") {
                                    const text = await page.$eval(
                                        sel,
                                        (el) => (el as HTMLElement).innerText
                                    );
                                    const randomName = `scraped-${new Date()
                                        .toISOString()
                                        .replace(/:/g, "-")}_${Math.floor(
                                            Math.random() * 1000
                                        )}.txt`;
                                    const outputDir = path.resolve("./app/scraped-texts");

                                    // Ensure directory exists
                                    if (!fs.existsSync(outputDir)) {
                                        fs.mkdirSync(outputDir, { recursive: true });
                                    }

                                    // Full path
                                    const filePath = path.join(outputDir, randomName);

                                    // Write text to file
                                    fs.writeFileSync(filePath, text, "utf-8");

                                    // logger.info(`📄 Scraped text saved to ${filePath}`);
                                } else if (step.scrape_type === "TABLE") {
                                    const table = await page.waitForSelector(sel);
                                    const rows =
                                        (await table?.$$eval("tr", (trs) =>
                                            trs.map((tr) => {
                                                const cells = Array.from(
                                                    tr.querySelectorAll("th, td")
                                                ) as HTMLTableCellElement[];
                                                return cells.map((cell) => cell.innerText);
                                            })
                                        )) || [];

                                    if (rows.length > 0) {
                                        const wb = XLSX.utils.book_new();
                                        const ws = XLSX.utils.aoa_to_sheet(rows);
                                        XLSX.utils.book_append_sheet(wb, ws, "TableData");

                                        const filename = `table_${Date.now()}.xlsx`;
                                        XLSX.writeFile(wb, filename);
                                        console.log(`✅ Saved table to ${filename}`);
                                    }
                                } else if (step.scrape_type === "DOWNLOAD") {
                                    const downloadDir = path.resolve(
                                        process.env.DOWNLOAD_PATH || "./app/downloads"
                                    );
                                    const waitTime = parseInt(
                                        step.wait_time?.toString() ||
                                        String(PAGE_DEFAULT_TIMEOUT_MS)
                                    );
                                    if (!fs.existsSync(downloadDir))
                                        fs.mkdirSync(downloadDir, { recursive: true });

                                    const cdp = await page.createCDPSession();
                                    await cdp.send("Page.setDownloadBehavior", {
                                        behavior: "allow",
                                        downloadPath: downloadDir,
                                    });

                                    const beforeFiles = new Set(fs.readdirSync(downloadDir));

                                    await page.waitForSelector(sel);
                                    await page.click(sel);
                                    await page.waitForNetworkIdle({
                                        idleTime: 500,
                                        timeout: waitTime,
                                    });
                                    let newFile: string | undefined;

                                    const timeout = Date.now() + 10000; // 10 seconds timeout

                                    while (Date.now() < timeout) {
                                        // const currentFiles = new Set(fs.readdirSync(downloadDir));
                                        const currentFiles = fs.readdirSync(downloadDir);
                                        for (const f of currentFiles) {
                                            if (!beforeFiles.has(f)) {
                                                newFile = f;
                                                break;
                                            }
                                        }

                                        if (newFile) break;
                                        // const diff = [...currentFiles].filter(f => !beforeFiles.has(f));
                                        // if (diff.length > 0) {
                                        //     newFile = diff[0];
                                        //     break;
                                        // }
                                        await wait(500);
                                    }

                                    if (!newFile) {
                                        throw new Error("No new file detected in download folder");
                                    }

                                    // let downloadedFilename: string | null = null;
                                    // let downloadGuid: string | null = null;
                                    // let isCompleted = false;

                                    // cdp.on('Browser.downloadWillBegin', (event: any) => {
                                    //     downloadedFilename = event.suggestedFilename;
                                    //     downloadGuid = event.guid;
                                    //     logger.info(`Download will begin: ${event.suggestedFilename}`);
                                    // });

                                    // // Also listen for completion (optional)
                                    // cdp.on('Browser.downloadProgress', (event: any) => {
                                    //     if (event.guid === downloadGuid) {
                                    //         if (!isCompleted && (event.state === 'completed' ||
                                    //             (event.receivedBytes > 0 && event.receivedBytes === event.totalBytes))) {
                                    //             isCompleted = true;
                                    //             logger.info(`✅ Download complete!`);
                                    //         } else if (event.state === 'canceled') {
                                    //             logger.warn(` Download canceled: ${downloadedFilename}`);
                                    //         }
                                    //     }
                                    // });

                                    // const start = Date.now();
                                    // while (!downloadedFilename && Date.now() - start < 30000) {

                                    //     await new Promise(r => setTimeout(r, 100));
                                    // }

                                    // if (!downloadedFilename || !isCompleted) {
                                    //     throw new Error("Download Error");
                                    // }
                                    await wait(3000);

                                    const downloadedFilePath = path.join(downloadDir, newFile!);
                                    const remoteFilePath = `/rpa/${newFile}`;

                                    await uploadFileToFTP(downloadedFilePath, remoteFilePath);
                                } else if (step.scrape_type === "SCREENSHOT") {
                                    const screenshotDir =
                                        process.env.SCREENSHOT_PATH ||
                                        path.resolve("./app/screenshots");
                                    // Ensure directory exists
                                    if (!fs.existsSync(screenshotDir)) {
                                        fs.mkdirSync(screenshotDir, { recursive: true });
                                    }
                                    if (step.selector) {
                                        const fileElement = await page.waitForSelector(sel);
                                        await fileElement?.screenshot({
                                            path: path.join(
                                                screenshotDir,
                                                `screenshot-${data.id}-${step.step_order}.png`
                                            ) as `${string}.png`,
                                        });
                                        break;
                                    }
                                    const screenshotPath = path.join(
                                        screenshotDir,
                                        `screenshot-${data.id}-${step.step_order}.png`
                                    ) as `${string}.png`;
                                    await page.screenshot({
                                        path: screenshotPath,
                                        fullPage: false,
                                    });
                                    logger.info(`Screenshot saved: ${screenshotPath}`);
                                }
                                break;

                            case "NAVIGATE":
                                const navigateUrl = `${data.startUrl}/${step.value}`;
                                await page.goto(navigateUrl, { waitUntil: "networkidle2" });
                                break;

                            case "CAPTCHA":
                                const captchaSel = getSelector(step, "captcha_selector");
                                const captchaElement = await page.waitForSelector(captchaSel);
                                if (!captchaElement)
                                    throw new Error("Captcha element not found");

                                const base64Captcha = await captchaElement.screenshot({
                                    encoding: "base64",
                                });

                                logger.info("Captcha screenshot captured", {
                                    request_id: data.request_id,
                                    rpa_id: data.id,
                                    step_order: step.step_order,
                                });

                                const captchaText = await solveCaptcha(base64Captcha);

                                if (!captchaText) {
                                    throw new Error(
                                        "Failed to solve captcha. Please check your GOOGLE_GEMINI_API_KEY environment variable."
                                    );
                                }

                                await page.type(sel, captchaText);

                                logger.info("Captcha solved and entered", {
                                    request_id: data.request_id,
                                    rpa_id: data.id,
                                    captcha_text: captchaText,
                                });
                                const delay = (ms: number) =>
                                    new Promise((resolve) => setTimeout(resolve, ms));
                                await delay(10000);
                                break;
                        }
                        logger.info("Step completed", {
                            request_id: data.request_id,
                            rpa_id: data.id,
                            step_name: step.Name,
                            action: step.action,
                            selector_type: step.selector_type,
                            selector: step.selector,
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
