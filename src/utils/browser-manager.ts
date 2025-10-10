import puppeteer, { Browser } from "puppeteer-core";

let browser: Browser | null = null;

/**
 * Get or create browser instance (singleton pattern)
 */
export async function getBrowserInstance(): Promise<Browser> {
    if (!browser) {
        const browserHost = process.env.BROWSER_WS_ENDPOINT || "http://chromium:9222";

        console.log(`Getting WebSocket endpoint from: ${browserHost}`);

        try {
            // Get the WebSocket endpoint from Chromium
            const response = await fetch(`${browserHost}/json/version`);
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
            
            const browserInfo = await response.json() as { webSocketDebuggerUrl?: string };
            let wsEndpoint = browserInfo.webSocketDebuggerUrl;
            
            if (!wsEndpoint) {
                throw new Error("No webSocketDebuggerUrl found in browser info");
            }

            // Replace localhost/127.0.0.1 with container hostname
            wsEndpoint = wsEndpoint.replace(/ws:\/\/(localhost|127\.0\.0\.1):9222/, 'ws://chromium:9222');

            console.log(`Connecting to WebSocket: ${wsEndpoint}`);

            browser = await puppeteer.connect({
                browserWSEndpoint: wsEndpoint,
            });

            console.log("Successfully connected to browser via WebSocket");

            // Handle browser disconnect events
            browser.on("disconnected", () => {
                console.log("Browser disconnected");
                browser = null;
            });

        } catch (error) {
            console.error("Failed to connect to browser:", error);
            throw new Error(`Cannot connect to browser: ${error}`);
        }
    }

    return browser;
}

/**
 * Close browser connection
 */
export async function closeBrowser(): Promise<void> {
    if (browser) {
        try {
            await browser.disconnect();
            console.log("Browser disconnected successfully");
        } catch (error) {
            console.error("Error disconnecting browser:", error);
        } finally {
            browser = null;
        }
    }
}

/**
 * Check if browser is connected
 */
export function isBrowserConnected(): boolean {
    return browser !== null && browser.isConnected();
}

/**
 * Reconnect if browser is disconnected
 */
export async function ensureBrowserConnection(): Promise<Browser> {
    if (!browser || !browser.isConnected()) {
        console.log("Browser not connected, reconnecting...");
        browser = null;
        return await getBrowserInstance();
    }
    return browser;
}