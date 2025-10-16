import { Page } from "puppeteer-core";
import { rpa } from "../dto/execute-rpa-dto.js";
import { closeBrowser, getBrowserInstance } from "../utils/browser-manager.js";
import logger from "../utils/logger.js";
import path from "path";


// Types for better type safety
type NavigationStep = rpa["navigation"][0];
type Flow = rpa["flows"][0];

// Function to build execution order based on flows
function buildExecutionOrder(navigationSteps: NavigationStep[], flows: Flow[]): NavigationStep[] {
    // Find the initial step
    const initialStep = navigationSteps.find(step => step.IsInitial === true);
    if (!initialStep) {
        throw new Error("No initial step found. At least one step must have IsInitial: true");
    }

    const executionOrder: NavigationStep[] = [];
    const visited = new Set<string>();

    // Start with the initial step
    let currentStep = initialStep;
    executionOrder.push(currentStep);
    visited.add(currentStep.ID);

    // Follow the flow chain until we reach the final step


    let stepNumber = 2;
    while (!currentStep.IsFinal) {
        // Find the flow where from_Step_id matches current step's ID
        const nextFlow = flows.find(flow => flow.from_Step_id === currentStep.ID);

        if (!nextFlow) {
            throw new Error(`No flow found for current step: ${currentStep.Name}`);
        }

        // Find the next step using the to_Step_id
        const nextStep = navigationSteps.find(step => step.ID === nextFlow.to_Step_id);

        if (!nextStep) {
            throw new Error("No navigation step found for flow's to_Step_id");
        }

        if (visited.has(nextStep.ID)) {
            break;
        }

        // Add to execution order
        executionOrder.push(nextStep);
        visited.add(nextStep.ID);
        currentStep = nextStep;

        stepNumber++;

        // Safety check to prevent infinite loops
        if (stepNumber > 100) {
            throw new Error("Potential infinite loop detected");
        }
    }

    return executionOrder;
}

// Function to execute a single step
async function executeStep(page: Page, step: NavigationStep, stepIndex: number): Promise<void> {

    logger.info(`Executing step ${stepIndex + 1}: ${step.action} on ${step.selector || step.value}`);
    const client = await page.createCDPSession();
    await client.send("Page.setDownloadBehavior", {
        behavior: "allow",
        downloadPath: "./downloads",
    });

    const selector = step.selector_type === "ID" ? `#${step.selector}` : `.${step.selector}`;
    if (selector && step.action !== "NAVIGATE") {
        await page.waitForSelector(selector, { timeout: 3000 });
    }
    switch (step.action) {
        case "HOVER":
            await page.hover(selector);
            break;

        case "SCROLL":
            await page.evaluate(`
                    const el = document.querySelector('${selector}');
                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                `);
            break;

        case "INPUT":
            await page.type(selector, step.value);
            break;

        case "CLICK":
            await page.waitForSelector(selector);
            await page.click(selector);
            await page.waitForNetworkIdle({ idleTime: 500, timeout: 15000 });

            break;

        case "NAVIGATE":
            await page.goto(step.value, {
                waitUntil: 'networkidle2'
            });
            break;

        case "WAIT":
            const waitTime = step.value ? parseInt(step.value) : 1000;
            await new Promise(resolve => setTimeout(resolve, waitTime));
            break;

        case "EXTRACT":
            if (selector) {
                const text = await page.$eval(selector, (el: any) => el.textContent);
            }
            break;

        default:
            break;



    }

    logger.info(`Executed step ${stepIndex + 1}: ${step.action} on ${step.selector || step.value}`);


    // Wait for additional condition if specified
    if (step.wait_for) {

        await page.waitForSelector(step.wait_for, { visible: true, timeout: 10000 });
    }


}

const executionInstance = async (startUrl: rpa["start_url"], navigationSteps: rpa["navigation"], flows: rpa["flows"]) => {
    let browser = null;
    let page: Page | null = null;
    const DOWNLOAD_PATH = process.env.DOWNLOAD_PATH || path.resolve("/app/downloads");

    // fs.mkdirSync(DOWNLOAD_PATH, { recursive: true });

    try {
        // Build the execution order based on flows
        const orderedSteps = buildExecutionOrder(navigationSteps, flows);

        // Launch browser
        browser = await getBrowserInstance();
        page = await browser.newPage();
        await page.setViewport({ width: 1080, height: 1024 });


        const client = await page.createCDPSession();
        await client.send("Page.setDownloadBehavior", {
            behavior: "allow",
            downloadPath: DOWNLOAD_PATH,
        });
        // Navigate to start URL
        await page.goto(startUrl, {
            waitUntil: 'networkidle2'
        });

        // Execute steps in the correct order
        for (let i = 0; i < orderedSteps.length; i++) {
            const step = orderedSteps[i];
            if (step) {
                await executeStep(page, step, i);
            }
        }

    } catch (error: any) {
        console.error("Execution error:", error);
        throw error;
    } finally {
        // Always close browser
        if (page) {
            // await page.close();
        }
    }
};

export default executionInstance;