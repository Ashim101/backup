import { Page, Frame, ElementHandle } from "puppeteer-core";
import path from "path";
import fs from "fs";
import XLSX from "xlsx";
import logger from "./logger";
import { solveCaptcha } from "./gemini";
import { wait } from "./wait-function";
import { uploadFileToSFTP } from "./ftp-client";
import { LOOP_CONFIG, rpa } from "../dto/execute-rpa-dto";

type SelectorField = "selector" | "wait_for" | "captcha_selector";

// Configuration: Auto-detect iframe if selector not found in main page
const AUTO_DETECT_IFRAME = true

/**
 * Get iframe by XPATH selector (iframe_selector is always XPATH)
 */
async function getIframeBySelector(
    page: Page,
    iframeSelector: string
): Promise<Frame> {
    // Always treat iframe_selector as XPATH
    const formattedSelector = iframeSelector.startsWith("xpath=")
        ? iframeSelector
        : `xpath=${iframeSelector}`;

    const iframeElement = await page.waitForSelector(formattedSelector);
    if (!iframeElement) {
        throw new Error(`Iframe not found: ${iframeSelector}`);
    }

    const frame = await iframeElement.contentFrame();
    if (!frame) {
        throw new Error(`Could not access iframe content: ${iframeSelector}`);
    }

    return frame;
}

/**
 * Search for selector in all iframes
 */
async function findSelectorInFrames(
    page: Page,
    selector: string,
    timeout: number
): Promise<Frame> {
    logger.info("Searching for selector in all iframes...", { selector });

    const frames = page.frames();
    for (const frame of frames) {
        if (frame === page.mainFrame()) continue; // Skip main frame

        try {
            await frame.waitForSelector(selector, { timeout });
            logger.info("Selector found in iframe", {
                selector,
                frameUrl: frame.url()
            });
            return frame;
        } catch {
            continue; // Try next frame
        }
    }

    throw new Error(`Selector not found in any iframe: ${selector}`);
}

/**
 * Helper function to find selector context (main page, explicit iframe, or auto-detected iframe)
 * Returns the frame/page context where the selector was found
 * Note: Frames don't have setDefaultTimeout(), so timeout must be passed to each operation
 */
async function findSelectorContext(
    page: Page,
    selector: string,
    step: rpa["navigation"][0],
    pageDefaultTimeoutMs: number
): Promise<Page | Frame> {
    // Check if explicit iframe selector is provided (always XPATH)
    if (step.iframe_selector) {
        logger.info("Using explicit iframe XPATH selector", {
            iframe_selector: step.iframe_selector
        });
        const frame = await getIframeBySelector(page, step.iframe_selector);
        await frame.waitForSelector(selector, { timeout: pageDefaultTimeoutMs });
        return frame;
    }

    // Try main page first
    try {
        await page.waitForSelector(selector);
        return page;
    } catch (error) {
        // If AUTO_DETECT_IFRAME is enabled, search all iframes
        if (AUTO_DETECT_IFRAME) {
            logger.info("Selector not found in main page, auto-detecting iframe...", { selector });
            const frame = await findSelectorInFrames(page, selector, pageDefaultTimeoutMs);
            return frame;
        } else {
            // If auto-detect is disabled, throw error
            throw new Error(`Selector not found in main page: ${selector}. Enable AUTO_DETECT_IFRAME=true or provide iframe_selector.`);
        }
    }
}

/**
 * Get the properly formatted selector based on selector type
 */
export const getSelector = (step: rpa["navigation"][0], field: SelectorField): string => {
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

export interface ExecuteStepOptions {

    page: Page;
    step: rpa["navigation"][0];
    data: {
        id: string;
        request_id: string;
        startUrl: string;
    };
    pageDefaultTimeoutMs: number;
    loopSelector?: string;
}

/**
 * Execute a single RPA step
 */
export async function executeStep(options: ExecuteStepOptions): Promise<void> {
    const { page, step, data, pageDefaultTimeoutMs } = options;
    const sel = getSelector(step, "selector");

    switch (step.action) {
        case "CLICK":
            await page.waitForNetworkIdle({ idleTime: 500 });
            const clickContext = await findSelectorContext(page, sel, step, pageDefaultTimeoutMs);
            await clickContext.waitForSelector(sel);
            await clickContext.click(sel);
            await page.waitForNetworkIdle({ idleTime: 500 });

            break;

        case "INPUT":
            await page.waitForNetworkIdle({ idleTime: 500 });
            const inputContext = await findSelectorContext(page, sel, step, pageDefaultTimeoutMs);
            await inputContext.waitForSelector(sel);
            const script = step.script;

            let value = step.value
            if (script) {
                value = new Function(script)();
                console.log("Executed script for INPUT action, value:", value);
            }

            // Ensure value is a string
            const inputValue = String(value || "");

            // Clear the input field first, then type the new value
            // await page.click(sel, { clickCount: 3 }); // Select all text
            // await page.keyboard.press('Backspace'); // Delete selected text

            if (inputValue) {
                await inputContext.type(sel, inputValue); // Add small delay between keystrokes
            }

            await page.waitForNetworkIdle({ idleTime: 1000 });
            break;

        case "HOVER":
            const hoverContext = await findSelectorContext(page, sel, step, pageDefaultTimeoutMs);
            await hoverContext.waitForSelector(sel);
            await hoverContext.hover(sel);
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
            const selectContext = await findSelectorContext(page, sel, step, pageDefaultTimeoutMs);
            await selectContext.waitForSelector(sel);
            await selectContext.select(sel, step.value);
            break;
        // case "LOOP":
        //     // LOOP is handled at cluster-manager level, not here
        //     logger.warn("LOOP action encountered in executeStep - should be handled at cluster level", {
        //         request_id: data.request_id,
        //         step_name: step.Name
        //     });
        //     break;

        case "SCRAPE":
            const scrapeContext = await findSelectorContext(page, sel, step, pageDefaultTimeoutMs);
            await scrapeContext.waitForSelector(sel);

            if (step.scrape_type === "INNER_TEXT") {
                const text = await scrapeContext.$eval(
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

            } else if (step.scrape_type === "TABLE") {
                const table = await scrapeContext.waitForSelector(sel);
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
                    String(pageDefaultTimeoutMs)
                );

                if (!fs.existsSync(downloadDir)) {
                    fs.mkdirSync(downloadDir, { recursive: true });
                }

                const cdp = await page.createCDPSession();
                await cdp.send("Page.setDownloadBehavior", {
                    behavior: "allow",
                    downloadPath: downloadDir,
                });

                const beforeFiles = new Set(fs.readdirSync(downloadDir));

                const downloadContext = await findSelectorContext(page, sel, step, pageDefaultTimeoutMs);
                await downloadContext.waitForSelector(sel, { visible: true });
                await downloadContext.click(sel);
                await page.waitForNetworkIdle({
                    idleTime: 1000,
                    timeout: waitTime,
                });

                let newFile: string | undefined;
                const timeout = Date.now() + 20000; // 20 seconds timeout

                while (Date.now() < timeout) {
                    const currentFiles = fs.readdirSync(downloadDir);
                    for (const f of currentFiles) {
                        if (f.endsWith('.crdownload') || f.endsWith('.tmp')) {
                            continue;
                        }
                        if (!beforeFiles.has(f)) {
                            newFile = f;
                            break;
                        }
                    }

                    if (newFile) break;
                    await wait(500);
                }

                if (!newFile) {
                    throw new Error("No new file detected in download folder");
                }

                await wait(3000);

                const downloadedFilePath = path.join(downloadDir, newFile);
                const remoteDirectory = step.output_directory || '/rpa';
                const now = new Date();
                const dateNow = now.toISOString()           // "2025-11-11T14:45:30.123Z"
                    .replace(/:/g, "-")                     // Replace ":" with "-" => "2025-11-11T14-45-30.123Z"
                    .replace(/\..+/, ""); const ext = path.extname(newFile); // ".pdf"
                const baseName = path.basename(newFile, ext).replace(/ /g, "_");; // "abc"
                const remoteFilePath = `${remoteDirectory}/${baseName}_${dateNow}${ext}`;

                await uploadFileToSFTP(downloadedFilePath, remoteFilePath);

            } else if (step.scrape_type === "SCREENSHOT") {
                const screenshotDir =
                    process.env.SCREENSHOT_PATH ||
                    path.resolve("./app/screenshots");

                // Ensure directory exists
                if (!fs.existsSync(screenshotDir)) {
                    fs.mkdirSync(screenshotDir, { recursive: true });
                }

                if (step.selector) {
                    const screenshotContext = await findSelectorContext(page, sel, step, pageDefaultTimeoutMs);
                    const fileElement = await screenshotContext.waitForSelector(sel);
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
            const captchaImgContext = await findSelectorContext(page, captchaSel, step, pageDefaultTimeoutMs);
            const captchaElement = await captchaImgContext.waitForSelector(captchaSel);

            if (!captchaElement) {
                throw new Error("Captcha element not found");
            }

            const base64Captcha = await captchaElement.screenshot({
                encoding: "base64",
            });

            logger.info("Captcha screenshot captured", {
                request_id: data.request_id,
                rpa_id: data.id,
                step_order: step.step_order,
            });

            const captchaText = await solveCaptcha(base64Captcha, step.prompt as string);

            if (!captchaText) {
                throw new Error(
                    "Failed to solve captcha. Please check your GOOGLE_GEMINI_API_KEY environment variable."
                );
            }

            const captchaInputContext = await findSelectorContext(page, sel, step, pageDefaultTimeoutMs);
            await captchaInputContext.type(sel, captchaText);

            logger.info("Captcha solved and entered", {
                request_id: data.request_id,
                rpa_id: data.id,
                captcha_text: captchaText,
            });

            const delay = (ms: number) =>
                new Promise((resolve) => setTimeout(resolve, ms));
            await delay(10000);
            break;

        case "NEW_TAB":
        case "CLOSE_TAB":
            // NEW_TAB and CLOSE_TAB are handled at cluster-manager level
            logger.info("Tab action handled at cluster level", {
                request_id: data.request_id,
                action: step.action,
                step_name: step.Name
            });
            break;

        default:
            logger.warn("Unknown action type", {
                request_id: data.request_id,
                rpa_id: data.id,
                action: step.action,
                step_name: step.Name,
            });
            break;
    }

    // Log step completion
    logger.info("Step completed", {
        request_id: data.request_id,
        rpa_id: data.id,
        step_name: step.Name,
        action: step.action,
        selector_type: step.selector_type,
        selector: step.selector,
    });
}
