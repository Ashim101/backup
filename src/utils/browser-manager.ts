// // import puppeteer, { Browser } from "puppeteer-core";
// // import http from "http";
// // import logger from "./logger.js";

// // let browser: Browser | null = null;

// // const MAX_RETRIES = 5;
// // const RETRY_DELAY_MS = 2000;

// // /**
// //  * Fetch the WebSocket Debugger URL from Chromium container
// //  */
// // async function getWebSocketUrl(browserHost: string): Promise<string> {
// //     for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
// //         try {
// //             const wsEndpoint = await new Promise<string>((resolve, reject) => {
// //                 const req = http.request(
// //                     `${browserHost}/json/version`,
// //                     { headers: { Host: "localhost" } },
// //                     (res) => {
// //                         if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));

// //                         let data = "";
// //                         res.on("data", (chunk) => (data += chunk));
// //                         res.on("end", () => {
// //                             try {
// //                                 const info = JSON.parse(data);
// //                                 if (!info.webSocketDebuggerUrl) {
// //                                     return reject(new Error("Missing webSocketDebuggerUrl"));
// //                                 }

// //                                 // Replace localhost with container hostname for Docker networking
// //                                 const fixedWs = info.webSocketDebuggerUrl.replace(
// //                                     /^ws:\/\/(localhost|127\.0\.0\.1)/,
// //                                     "ws://chromium:9222"
// //                                 );

// //                                 resolve(fixedWs);
// //                             } catch (err) {
// //                                 reject(err);
// //                             }
// //                         });
// //                     }
// //                 );

// //                 req.on("error", reject);
// //                 req.end();
// //             });

// //             return wsEndpoint; // Success, return WS endpoint
// //         } catch (err) {
// //             console.warn(`Attempt ${attempt} failed: ${err}. Retrying in ${RETRY_DELAY_MS}ms...`);
// //             if (attempt < MAX_RETRIES) await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
// //             else throw err;
// //         }
// //     }

// //     throw new Error("Failed to get WebSocket URL after multiple attempts");
// // }

// // /**
// //  * Get or create browser instance (singleton)
// //  */
// // export async function getBrowserInstance(): Promise<Browser> {
// //     if (!browser) {
// //         const browserHost = process.env.BROWSER_WS_ENDPOINT || "http://chromium:9222";

// //         try {
// //             const wsEndpoint = await getWebSocketUrl(browserHost);

// //             browser = await puppeteer.connect({ browserWSEndpoint: wsEndpoint },);
// //             logger.info("✅ Successfully connected to browser via WebSocket");

// //         } catch (error) {
// //             logger.error("❌ Failed to connect to browser:", error);
// //             throw new Error(`Cannot connect to browser at ${browserHost}: ${error}`);
// //         }
// //     }

// //     return browser;
// // }

// // /**
// //  * Close browser connection gracefully
// //  */
// // export async function closeBrowser(): Promise<void> {
// //     if (browser) {
// //         try {
// //             await browser.disconnect();
// //             logger.info("Browser disconnected");
// //         } catch (err) {
// //             logger.error("Error while disconnecting browser:", err);
// //         } finally {
// //             browser = null;
// //         }
// //     }
// // }

// // /**
// //  * Check if browser is connected
// //  */
// // export function isBrowserConnected(): boolean {
// //     return browser !== null && browser.isConnected();
// // }

// // /**
// //  * Reconnect if browser is disconnected
// //  */
// // export async function ensureBrowserConnection(): Promise<Browser> {
// //     if (!browser || !browser.isConnected()) {
// //         console.log("🔄 Browser not connected, reconnecting...");
// //         browser = null;
// //         return await getBrowserInstance();
// //     }
// //     return browser;
// // }


// import puppeteer, { Browser } from "puppeteer-core";
// import logger from "./logger.js";

// let browser: Browser | null = null;
// let browserLaunchPromise: Promise<Browser> | null = null;

// /**
//  * Get or create browser instance (singleton) using local executable
//  * Race-condition safe: multiple simultaneous calls will wait for the same browser instance
//  */
// export async function getBrowserInstance(): Promise<Browser> {
//     // If browser already exists and is connected, return it
//     if (browser && browser.isConnected()) {
//         logger.info("♻️  Reusing existing browser instance");
//         return browser;
//     }

//     // If browser is currently being launched, wait for that launch to complete
//     if (browserLaunchPromise) {
//         logger.info("⏳ Browser is launching, waiting for it to complete...");
//         return browserLaunchPromise;
//     }

//     // Start launching browser - store the promise so other calls can wait
//     logger.info("🚀 Launching new Chrome browser instance...");

//     browserLaunchPromise = (async () => {
//         try {
//             // Path to local Chrome or Chromium executable
//             const executablePath = process.env.CHROME_PATH || "/usr/bin/google-chrome";

//             const newBrowser = await puppeteer.launch({
//                 headless: false,           // Set true if you want headless
//                 executablePath,            // Local Chrome executable
//                 args: [
//                     "--no-sandbox",
//                     "--disable-setuid-sandbox",
//                     "--disable-gpu",
//                     "--disable-dev-shm-usage",
//                     "--disable-background-networking",
//                     "--disable-background-timer-throttling",
//                     "--disable-breakpad",
//                     "--disable-component-update",
//                     "--disable-default-apps",
//                     "--disable-popup-blocking",
//                     "--disable-translate",
//                     "--hide-scrollbars",
//                     "--metrics-recording-only",
//                     "--no-first-run",
//                     "--safebrowsing-disable-auto-update",
//                     "--remote-allow-origins=*"
//                 ],
//             });

//             browser = newBrowser;
//             logger.info("✅ Successfully launched local Chrome/Chromium");

//             return newBrowser;

//         } catch (error) {
//             browser = null;
//             logger.error("❌ Failed to launch browser:", error);
//             throw new Error(`Cannot launch local Chrome: ${error}`);
//         } finally {
//             // Clear the launch promise after completion (success or failure)
//             browserLaunchPromise = null;
//         }
//     })();

//     return browserLaunchPromise;
// }

// /**
//  * Close browser connection gracefully
//  */
// export async function closeBrowser(): Promise<void> {
//     if (browser) {
//         try {
//             await browser.close();  // Close local Chrome
//             logger.info("Browser closed");
//         } catch (err) {
//             logger.error("Error while closing browser:", err);
//         } finally {
//             browser = null;
//         }
//     }
// }

// /**
//  * Check if browser is connected
//  */
// export function isBrowserConnected(): boolean {
//     return browser !== null && browser.isConnected();
// }

// /**
//  * Reconnect if browser is disconnected
//  */
// export async function ensureBrowserConnection(): Promise<Browser> {
//     if (!browser || !browser.isConnected()) {
//         console.log("🔄 Browser not connected, launching local Chrome...");
//         browser = null;
//         return await getBrowserInstance();
//     }
//     return browser;
// }
