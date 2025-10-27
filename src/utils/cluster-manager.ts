import { Cluster } from "puppeteer-cluster";
import logger from "./logger.js";
import { getSteps } from "../services/execution-instance.js";
import path from "path";
import fs from "fs";

let cluster: Cluster | null = null;
let initPromise: Promise<void> | null = null;

/**
 * Initialize cluster and define the task
 * The task defines what each worker should do with the data
 */
export async function initialize<T>(): Promise<void> {
    // If already initialized, return immediately
    if (cluster) return;

    // If initialization is in progress, wait for it
    if (initPromise) return initPromise;

    // Start initialization
    initPromise = (async () => {
        logger.info("🚀 Initializing cluster...");

        cluster = await Cluster.launch({
            concurrency: Cluster.CONCURRENCY_CONTEXT,
            // maxConcurrency: parseInt(process.env.CLUSTER_MAX_CONCURRENCY || "4"),
            maxConcurrency: 4,
            puppeteerOptions: {
                headless: true,
                executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
                args: [
                    "--no-sandbox",
                    "--disable-setuid-sandbox",
                    "--disable-gpu",
                    "--disable-dev-shm-usage",
                ],
            },
            retryLimit: 2,
            retryDelay: 1000,
        });

        // Define the task that each worker will execute
        // await cluster.task(taskHandler);
        await cluster.task(async ({ page, data }) => {
            logger.info(`🎯 ${data.id}`);

            // Setup page
            await page.setViewport({ width: 1080, height: 1024 });
            const cdp = await page.createCDPSession();
            await cdp.send("Page.setDownloadBehavior", {
                behavior: "allow",
                downloadPath: process.env.DOWNLOAD_PATH || path.resolve("./app/downloads"),
            });

            // Navigate to start URL
            await page.goto(data.startUrl, { waitUntil: 'networkidle2' });

            // Get ordered steps
            const steps = getSteps(data.navigationSteps, data.flows);

            // Execute each step
            for (const step of steps) {
                const sel = step.selector_type === "ID" ? `#${step.selector}` : `.${step.selector}`;

                switch (step.action) {
                    case "NAVIGATE":
                        await page.goto(step.value, { waitUntil: 'networkidle2' });
                        break;
                    case "CLICK":
                        await page.waitForSelector(sel, { timeout: 3000 }).catch(() => { });
                        await page.click(sel);
                        await page.waitForNetworkIdle({ idleTime: 500, timeout: 15000 }).catch(() => { });
                        break;
                    case "INPUT":
                        await page.waitForSelector(sel, { timeout: 3000 }).catch(() => { });
                        await page.type(sel, step.value);
                        break;
                    case "HOVER":
                        await page.waitForSelector(sel, { timeout: 3000 }).catch(() => { });
                        await page.hover(sel);
                        break;
                    case "SCROLL":
                        await page.evaluate(`document.querySelector('${sel}')?.scrollIntoView()`);
                        break;
                    case "WAIT":
                        await new Promise(r => setTimeout(r, parseInt(step.value) || 1000));
                        break;
                    case "EXTRACT":
                        const text = await page.$eval(sel, (el: any) => el.textContent).catch(() => null);
                        if (text) logger.info(`📄 ${text}`);
                        break;
                    case "SCREENSHOT":
                        const screenshotDir = process.env.SCREENSHOT_PATH || path.resolve("./app/screenshots");
                        // Ensure directory exists
                        if (!fs.existsSync(screenshotDir)) {
                            fs.mkdirSync(screenshotDir, { recursive: true });
                        }
                        if (step.selector) {
                            const fileElement = await page.waitForSelector(sel, { timeout: 3000 })
                            await fileElement?.screenshot({ path: path.join(screenshotDir, `screenshot-${data.id}-${step.step_order}.png`) as `${string}.png` });
                            break;
                        }
                        const screenshotPath = path.join(screenshotDir, `screenshot-${data.id}-${step.step_order}.png`) as `${string}.png`;
                        await page.screenshot({ path: screenshotPath, fullPage: false });
                        logger.info(`📸 Screenshot saved: ${screenshotPath}`);
                        break;
                }

                if (step.wait_for) {
                    await page.waitForSelector(step.wait_for, { timeout: 10000 }).catch(() => { });
                }
            }

            logger.info(`✅ ${data.id}`);
        });

        cluster.on("taskerror", (err, data, willRetry) => {

            if (willRetry)
                logger.info(`Task failed for ${data.id}.. \n Error ${err?.message} Retrying...`)
            else {
                logger.error(`❌ Task error: ${err?.message}`);
            }

        });

        logger.info("✅ Cluster ready");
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
        logger.info("✅ Cluster closed");
    }
}
