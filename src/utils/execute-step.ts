import { Page } from "puppeteer-core";
import path from "path";
import fs from "fs";
import XLSX from "xlsx";
import logger from "./logger";
import { solveCaptcha } from "./gemini";
import { wait } from "./wait-function";
import { uploadFileToSFTP } from "./ftp-client";
import { LOOP_CONFIG, rpa } from "../dto/execute-rpa-dto";

type SelectorField = "selector" | "wait_for" | "captcha_selector";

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
            await page.waitForSelector(sel);
            await page.click(sel);
            await page.waitForNetworkIdle({ idleTime: 500 });
            break;

        case "INPUT":
            await page.waitForNetworkIdle({ idleTime: 500 });
            await page.waitForSelector(sel);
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
                await page.type(sel, inputValue); // Add small delay between keystrokes
            }

            await page.waitForNetworkIdle({ idleTime: 1000 });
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
        // case "LOOP":
        //     // LOOP is handled at cluster-manager level, not here
        //     logger.warn("LOOP action encountered in executeStep - should be handled at cluster level", {
        //         request_id: data.request_id,
        //         step_name: step.Name
        //     });
        //     break;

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

                await page.waitForSelector(sel);
                await page.click(sel);
                await page.waitForNetworkIdle({
                    idleTime: 500,
                    timeout: waitTime,
                });

                let newFile: string | undefined;
                const timeout = Date.now() + 10000; // 10 seconds timeout

                while (Date.now() < timeout) {
                    const currentFiles = fs.readdirSync(downloadDir);
                    for (const f of currentFiles) {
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
