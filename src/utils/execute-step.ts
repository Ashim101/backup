import { Page, Frame, ElementHandle } from "puppeteer-core";
import path from "path";
import fs from "fs";
import XLSX from "xlsx";
import logger from "./logger";
import { solveCaptcha } from "./gemini";
import { wait } from "./wait-function";
import { uploadFileToSFTP, uploadFolderToSFTP } from "./ftp-client";
import { LOOP_CONFIG, newRpa } from "../dto/execute-rpa-dto";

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
export async function findSelectorInFrames(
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
export async function findSelectorContext(
    page: Page,
    selector: string,
    step: newRpa["navigation"][0],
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
        await page.waitForSelector(selector, { timeout: pageDefaultTimeoutMs });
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
export const getSelector = (step: newRpa["navigation"][0], field: SelectorField): string => {
    if (field === "selector") {
        if (step.selector_type === "XPATH") {
            // XPath should not be modifiedcl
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
    step: newRpa["navigation"][0];
    data: {
        id: string;
        request_id: string;
        startUrl: string;
        name: string;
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

        case "KEYBOARD_ENTER":

            const enterWaitTime = step.wait_time || 2000;

            // Set up dialog handler to auto-accept any browser alerts/confirms
            let dialogDetected = false;
            const dialogHandler = async (dialog: any) => {
                dialogDetected = true;
                logger.info("Browser dialog detected and accepting", {
                    type: dialog.type(),
                    message: dialog.message()
                });
                try {
                    await dialog.accept();
                    logger.info("Dialog accepted");
                } catch (err: any) {
                    logger.warn("Dialog already handled", { error: err?.message });
                }
            };

            // Remove any existing dialog handlers first to prevent duplicates
            page.removeAllListeners('dialog');
            // Listen for dialogs that may appear during or after wait
            page.on('dialog', dialogHandler);

            await wait(enterWaitTime);

            // If dialog appeared, it's already handled
            if (dialogDetected) {
                logger.info("Dialog was handled during wait");
            } else {
                // No dialog yet, try pressing Enter (might trigger one or work on focused element)
                logger.info("No dialog detected, pressing Enter key");
                await page.keyboard.press('Enter');
                // logger.info("Enter key pressed");

                // Wait a bit for any dialog that might appear after Enter
                await wait(1000);

                // if (dialogDetected) {
                //     logger.info("Dialog appeared after Enter press and was handled");
                // }
            }

            // Clean up listener
            page.off('dialog', dialogHandler);
            break;

        case "CLICK":
            await page.waitForNetworkIdle({ idleTime: 500 });
            const clickContext = await findSelectorContext(page, sel, step, pageDefaultTimeoutMs);
            await clickContext.waitForSelector(sel);

            // Set up dialog handler for any alerts after click
            // let clickDialogAppeared = false;
            // const clickDialogHandler = async (dialog: any) => {
            //     clickDialogAppeared = true;
            //     logger.info("Dialog detected after click", {
            //         type: dialog.type(),
            //         message: dialog.message(),
            //         request_id: data.request_id,
            //         step_name: step.name
            //     });
            //     try {
            //         await dialog.accept();
            //         logger.info("Dialog accepted after click", {
            //             request_id: data.request_id
            //         });
            //     } catch (err: any) {
            //         logger.warn("Dialog already handled", { error: err?.message });
            //     }
            // };

            // Remove any existing dialog handlers first to prevent duplicates
            // page.removeAllListeners('dialog');
            // page.once('dialog', clickDialogHandler);

            // try {
            await clickContext.click(sel);

            // Wait for any navigation/page changes after click
            try {
                await page.waitForNetworkIdle({ idleTime: 1000, timeout: 3000 });
            } catch {
                // Ignore timeout - page might not have network activity
            }
            // } finally {
            //     // Clean up dialog listener
            //     page.off('dialog', clickDialogHandler);
            // }
            break;

        case "INPUT":
            await page.waitForNetworkIdle({ idleTime: 500 });
            const inputContext = await findSelectorContext(page, sel, step, pageDefaultTimeoutMs);
            // await inputContext.waitForSelector(sel);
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
            logger.info("Input value entered", {
                inputValue
                // input_value: inputValue // Avoid logging sensitive data
            });

            await page.keyboard.press('Tab'); // Move focus away to trigger any onBlur events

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
                setTimeout(r, parseInt(step.value || "1000") || 1000)
            );
            break;

        case "SELECT":
            const selectContext = await findSelectorContext(page, sel, step, pageDefaultTimeoutMs);
            await selectContext.waitForSelector(sel);
            await selectContext.select(sel, step.value || "");
            await page.waitForNetworkIdle({ idleTime: 500 });
            break;
        // case "LOOP":
        //     // LOOP is handled at cluster-manager level, not here
        //     logger.warn("LOOP action encountered in executeStep - should be handled at cluster level", {
        //         request_id: data.request_id,
        //         step_name: step.name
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
                const baseDownloadDir = path.resolve(
                    process.env.DOWNLOAD_PATH || "./app/downloads"
                );

                // Download directory: /downloads/nameofrpa (no date subfolder locally)
                let downloadDir = baseDownloadDir;

                // If data.name exists, create a subfolder for it
                if (data.name) {
                    downloadDir = path.join(baseDownloadDir, data.name);
                }

                // const dateWiseFolder = step.scrape_config?.date_wise_folder ?? true; // Default to true for backward compatibility

                const waitTime = parseInt(
                    step.wait_time?.toString() ||
                    String(pageDefaultTimeoutMs)
                );

                // Create download folder if it doesn't exist
                if (!fs.existsSync(downloadDir)) {
                    fs.mkdirSync(downloadDir, { recursive: true });
                    // logger.info("Created download folder", { downloadDir, dateWiseFolder });
                }

                const cdp = await page.createCDPSession();
                await cdp.send("Page.setDownloadBehavior", {
                    behavior: "allow",
                    downloadPath: downloadDir,
                });

                const beforeFiles = new Set(fs.readdirSync(downloadDir));

                const downloadContext = await findSelectorContext(page, sel, step, pageDefaultTimeoutMs);
                await downloadContext.waitForSelector(sel, { visible: true, timeout: pageDefaultTimeoutMs });

                // Set up dialog handler for "No records found" alerts
                let dialogAppeared = false;
                const downloadDialogHandler = async (dialog: any) => {
                    dialogAppeared = true;
                    logger.info("Dialog detected during download", {
                        type: dialog.type(),
                        message: dialog.message(),
                        request_id: data.request_id
                    });
                    try {
                        await dialog.accept();
                        logger.info("Dialog accepted - no records to download", {
                            request_id: data.request_id
                        });
                    } catch (err: any) {
                        logger.warn("Dialog already handled", { error: err?.message });
                    }
                };

                // Remove any existing dialog handlers first to prevent duplicates
                page.removeAllListeners('dialog');
                page.once('dialog', downloadDialogHandler);

                try {
                    await downloadContext.click(sel);
                    await page.waitForNetworkIdle({
                        idleTime: 1000,
                        timeout: waitTime,
                    });

                    // Wait a bit to see if dialog appears
                    // await wait(1500);

                    // If dialog appeared, skip the rest of file handling
                    if (dialogAppeared) {
                        logger.info("Skipping file handling - no records found", {
                            request_id: data.request_id
                        });
                        break;
                    }
                    else {

                        let newFile: string | undefined;
                        const timeout = Date.now() + waitTime; // Use same timeout as network wait
                        const shortTimeout = Date.now() + 5000; // Initial 5-second check

                        // First, do a quick 5-second check
                        while (Date.now() < shortTimeout) {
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

                            if (newFile) {
                                break; // Exit loop immediately when file is found
                            }
                            await wait(500);
                        }

                        // If no file found in 5 seconds, likely no data - skip gracefully
                        if (!newFile) {
                            logger.info("No file detected after 5 seconds - likely no records to download", {
                                request_id: data.request_id
                            });
                            break; // Skip file handling and continue to next step
                        }

                        // Rename the file after detection loop completes
                        const ext = path.extname(newFile);
                        let newFileName: string;

                        // Check if rename selector is provided in scrape_config
                        if (step.scrape_config?.rename_file_selector) {
                            try {
                                const renameCode = step.scrape_config.rename_file_selector;
                                logger.info("Executing filename extraction code", { code: renameCode });

                                // Execute the code with page context available
                                // The code should be a valid expression that returns a string

                                const asyncFunction = new Function('page', `return (async () => {${renameCode}})();`);

                                const extractedText = await asyncFunction(page);
                                // Clean the extracted text for use as filename
                                const cleanedName = String(extractedText).trim().replace(/[^\w\s-]/g, '').replace(/\s+/g, '_');
                                newFileName = `${cleanedName}${ext}`;

                                logger.info("Extracted filename", {
                                    extractedText,
                                    cleanedName
                                });
                            } catch (err: any) {
                                logger.warn("Failed to execute rename script, using default naming", {
                                    error: err?.message
                                });
                                // Fallback to timestamp-based naming
                                const timestamp = new Date();
                                const dateNow = timestamp.toISOString()
                                    .replace(/:/g, "-")
                                    .replace(/\..+/, "");
                                const baseName = path.basename(newFile, ext).replace(/ /g, "_");
                                newFileName = `${baseName}_${dateNow}${ext}`;
                            }
                        } else {
                            // Default timestamp-based naming
                            const timestamp = new Date();
                            const dateNow = timestamp.toISOString()
                                .replace(/:/g, "-")
                                .replace(/\..+/, "");
                            const baseName = path.basename(newFile, ext).replace(/ /g, "_");
                            newFileName = `${baseName}_${dateNow}${ext}`;
                        }

                        const oldFilePath = path.join(downloadDir, newFile);
                        const newFilePath = path.join(downloadDir, newFileName);

                        // Rename the file once
                        fs.renameSync(oldFilePath, newFilePath);
                    }

                    // No dialog, proceed with download

                } finally {
                    // Clean up dialog listener
                    page.off('dialog', downloadDialogHandler);
                }


                // logger.info("File downloaded and renamed", {
                //     oldName: newFile,
                //     newName: newFileName,
                //     downloadDir
                // });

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

            break;

        case "SFTP_UPLOAD":
            // Upload all files from download folder to SFTP
            const uploadBaseDir = path.resolve(
                process.env.DOWNLOAD_PATH || "./app/downloads"
            );

            // Get folder path: /downloads/nameofrpa
            let uploadFolderPath = uploadBaseDir;
            if (data.name) {
                uploadFolderPath = path.join(uploadBaseDir, data.name);
            }

            // Check if folder exists
            if (!fs.existsSync(uploadFolderPath)) {
                logger.warn("Upload folder does not exist", {
                    request_id: data.request_id,
                    folder: uploadFolderPath
                });
                break;
            }

            // Get remote directory and date-wise folder setting
            const remoteBaseDir = step.output_directory || 'rpa';
            const uploadDateWise = step.date_wise_folder;

            // Build remote path: outputdirectory/nameofrpa
            let remoteUploadDir = remoteBaseDir;
            if (data.name) {
                remoteUploadDir = `${remoteBaseDir}/${data.name}`;
            }

            logger.info("Starting SFTP folder upload", {
                request_id: data.request_id,
                localFolder: uploadFolderPath,
                remoteBaseDir: remoteUploadDir,
                dateWiseFolder: uploadDateWise
            });

            // Upload entire folder
            await uploadFolderToSFTP(uploadFolderPath, remoteUploadDir, uploadDateWise);

            logger.info("SFTP folder upload completed", {
                request_id: data.request_id,
                folder: uploadFolderPath
            });
            break;

        case "NEW_TAB":
        case "CLOSE_TAB":
            // NEW_TAB and CLOSE_TAB are handled at cluster-manager level
            logger.info("Tab action handled at cluster level", {
                request_id: data.request_id,
                action: step.action,
                step_name: step.name
            });
            break;

        default:
            logger.warn("Unknown action type", {
                request_id: data.request_id,
                rpa_id: data.id,
                action: step.action,
                step_name: step.name,
            });
            break;
    }

    // Log step completion
    logger.info("Step completed", {
        request_id: data.request_id,
        rpa_id: data.id,
        step_name: step.name,
        action: step.action,
        selector_type: step.selector_type,
        selector: step.selector,
    });
}

/**
 * Handle opening a new tab
 */
export async function handleNewTab(
    page: Page,
    selector: string,
    pageDefaultTimeoutMs: number
): Promise<Page> {
    await page.waitForSelector(selector, { timeout: pageDefaultTimeoutMs });

    const newPagePromise = new Promise<Page>((resolve) =>
        page.browser().once('targetcreated', async target => {
            const newPage = await target.page();
            if (newPage) resolve(newPage);
        })
    );

    await page.click(selector, { button: 'middle' });
    const newPage = await newPagePromise;
    await newPage.bringToFront();
    await wait(1000); // Small wait after tab switch

    return newPage;
}

/**
 * Handle closing the current tab and returning to the previous one
 */
export async function handleCloseTab(
    currentPage: Page,
    pageStack: Page[]
): Promise<Page | null> {
    await currentPage.close();
    pageStack.pop();

    if (pageStack.length > 0) {
        const previousPage = pageStack[pageStack.length - 1];
        await previousPage.bringToFront();
        await wait(1000); // Small wait after tab switch
        return previousPage;
    }

    return null;
}
