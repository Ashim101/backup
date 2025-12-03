import { Page } from "puppeteer-core";
import logger from "../utils/logger";
import { ExecuteRpaProps, getSubFlowSteps } from "./execution-instance";
import { executeStep, getSelector, handleNewTab, handleCloseTab } from "../utils/execute-step";
import { newRpa } from "../dto/execute-rpa-dto";
import { wait } from "../utils/wait-function";
import { getLoopProgress, updateLoopProgress } from "./execution-progress";
import dayjs from "dayjs";
import { evaluateExpression } from "../utils/expression-evaluator";

export async function executeLoop(
    page: Page,
    step: newRpa["navigation"][0],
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

    // Get last completed iteration to resume from
    const lastCompletedIteration = getLoopProgress(data.request_id, step.id);
    if (lastCompletedIteration >= 0) {
        logger.info("Resuming loop execution", {
            request_id: data.request_id,
            step_id: step.id,
            last_completed_iteration: lastCompletedIteration
        });
    }

    // Helper to execute sub-flow steps
    const executeSubFlow = async (
        iterationIndex: number,
        currentValue: string,
        loopPage: Page,
        pageStack: Page[]
    ) => {
        let currentPage = loopPage;

        for (let j = 0; j < subFlowSteps.length; j++) {
            const subStep = subFlowSteps[j];

            // Handle NEW_TAB within loop
            if (subStep.action === "NEW_TAB") {
                // For first step, use custom selector value with proper formatting
                let actualSelector: string;
                if (j === 0 && loop_type === "CUSTOM") {
                    const modifiedStep = { ...subStep, selector: currentValue, selector_type: "XPATH" as const };
                    actualSelector = getSelector(modifiedStep, "selector");
                } else if (j === 0 && loop_type === "SELECTOR") {
                    // For SELECTOR loop, use indexed XPATH selector: (selector)[n+1]
                    const indexedSelector = `${currentValue}[${iterationIndex + 1}]`;
                    const modifiedStep = { ...subStep, selector: indexedSelector, selector_type: "XPATH" as const };
                    actualSelector = getSelector(modifiedStep, "selector");
                } else {
                    actualSelector = getSelector(subStep, "selector");
                }

                logger.info("NEW_TAB: Opening new tab in loop", {
                    request_id: data.request_id,
                    iteration: iterationIndex + 1,
                    selector: actualSelector,
                    selector_type: subStep.selector_type
                });

                currentPage = await handleNewTab(currentPage, actualSelector, pageDefaultTimeoutMs);
                pageStack.push(currentPage);

                logger.info("NEW_TAB in loop: Switched to new tab", {
                    request_id: data.request_id,
                    step_name: subStep.name,
                    iteration: iterationIndex + 1
                });
            }
            // Handle CLOSE_TAB within loop
            else if (subStep.action === "CLOSE_TAB") {
                const previousPage = await handleCloseTab(currentPage, pageStack);
                if (previousPage) {
                    currentPage = previousPage;
                    logger.info("CLOSE_TAB in loop: Returned to previous tab", {
                        request_id: data.request_id,
                        step_name: subStep.name,
                        iteration: iterationIndex + 1
                    });
                }
            }
            // Regular step execution
            else {
                // For the first step (from step), use the custom selector value if applicable
                if (j === 0 && loop_type === "CUSTOM") {
                    const modifiedStep = { ...subStep, selector: currentValue };
                    await executeStep({
                        page: currentPage,
                        step: modifiedStep,
                        data: {
                            id: data.id,
                            request_id: data.request_id,
                            startUrl: data.startUrl,
                            name: data.name
                        },
                        pageDefaultTimeoutMs,
                    });
                } else if (j === 0 && loop_type === "SELECTOR") {
                    // For SELECTOR loop, use indexed XPATH selector: (selector)[n+1]
                    const indexedSelector = `${currentValue}[${iterationIndex + 2}]`;
                    const modifiedStep = { ...subStep, selector: indexedSelector, selector_type: "XPATH" as const };
                    await executeStep({
                        page: currentPage,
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
                        page: currentPage,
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
    };

    if (loop_type === "CUSTOM") {
        // CUSTOM: Iterate through custom values
        const values = loopConfig.loop_type_custom || [];

        for (let i = 0; i < values.length; i++) {
            if (i <= lastCompletedIteration) {
                logger.info(`Skipping completed loop iteration ${i + 1}/${values.length}`, {
                    request_id: data.request_id,
                    value: values[i]
                });
                continue;
            }

            logger.info(`Loop iteration ${i + 1}/${values.length}`, {
                request_id: data.request_id,
                value: values[i]
            });

            await executeSubFlow(i, values[i], page, [page]);
            updateLoopProgress(data.request_id, step.id, i);
        }
    } else if (loop_type === "DATE_RANGE") {
        // DATE_RANGE: Iterate through date range
        const dateConfig = loopConfig.loop_type_date_range;
        if (!dateConfig) {
            throw new Error("DATE_RANGE loop missing loop_type_date_range");
        }

        const { startDate, endDate, increment, incrementUnit, format, fromDateSelector, toDateSelector } = dateConfig;

        // Generate date range
        const dates: string[] = [];
        let current = dayjs(startDate === "today" ? undefined : startDate);
        const end = dayjs(endDate === "today" ? undefined : endDate);

        while (current.isBefore(end) || current.isSame(end, 'day')) {
            dates.push(current.format(format));
            current = current.add(increment, incrementUnit);
        }

        logger.info(`Generated ${dates.length} dates for DATE_RANGE loop`, {
            request_id: data.request_id,
            startDate,
            endDate,
            dates_count: dates.length
        });

        for (let i = 0; i < dates.length; i++) {
            const dateValue = dates[i];

            if (i <= lastCompletedIteration) {
                logger.info(`Skipping completed loop iteration ${i + 1}/${dates.length}`, {
                    request_id: data.request_id,
                    date: dateValue
                });
                continue;
            }

            logger.info(`Loop iteration ${i + 1}/${dates.length}`, {
                request_id: data.request_id,
                date: dateValue
            });

            // Input dates if selectors are provided
            if (fromDateSelector) {
                await page.waitForSelector(fromDateSelector);
                await page.click(fromDateSelector, { clickCount: 3 });
                await page.type(fromDateSelector, dateValue);
                logger.info(`Typed From Date: ${dateValue}`, { request_id: data.request_id });
            }

            if (toDateSelector) {
                await page.waitForSelector(toDateSelector);
                await page.click(toDateSelector, { clickCount: 3 });
                await page.type(toDateSelector, dateValue);
                logger.info(`Typed To Date: ${dateValue}`, { request_id: data.request_id });
            }

            await executeSubFlow(i, dateValue, page, [page]);
            updateLoopProgress(data.request_id, step.id, i);
        }
    } else if (loop_type === "SELECTOR") {
        // SELECTOR: Iterate through DOM elements
        const selector = loopConfig.loop_type_selector;
        if (!selector) {
            throw new Error("SELECTOR loop missing loop_type_selector");
        }

        const finalSelector = `xpath=${selector}`;
        const elements = await page.$$(finalSelector);
        logger.info(`Found ${elements.length} elements for SELECTOR loop`, {
            request_id: data.request_id,
            selector: finalSelector
        });

        for (let i = 0; i < elements.length; i++) {
            if (i <= lastCompletedIteration) {
                logger.info(`Skipping completed loop iteration ${i + 1}/${elements.length}`, {
                    request_id: data.request_id,
                    selector: finalSelector,
                    elementIndex: i
                });
                continue;
            }

            logger.info(`Loop iteration ${i + 1}/${elements.length}`, {
                request_id: data.request_id,
                selector: finalSelector,
                elementIndex: i
            });

            // Pass the original selector, logic inside executeSubFlow handles specific element targeting if needed
            // But for SELECTOR loop, we might want to pass a specific selector for the current element?
            // The original code used `${selector}:nth-of-type(${i + 1})` or just `selector`
            // Let's stick to the original logic: pass the selector, and let executeSubFlow handle it
            // Actually, executeSubFlow uses `currentValue` as selector for the first step if it's CUSTOM or SELECTOR
            // So we pass the selector string here.

            // Wait, the original code had:
            // const modifiedStep = { ...subStep, selector: `${selector}` };
            // So it seems it just re-uses the selector? That seems odd for a loop, but I'll preserve it.
            // Ah, looking closely at original code:
            // const modifiedStep = { ...subStep, selector: `${selector}` };
            // It seems it was iterating but using the same selector? Or maybe relying on state?
            // The comment said: "For first step, use indexed selector" but the code was using just `selector`.
            // I will pass `selector` as currentValue.

            await executeSubFlow(i, finalSelector, page, [page]);
            updateLoopProgress(data.request_id, step.id, i);
        }
    }
    else if (loop_type === "EXPRESSION") {
        const expression = loopConfig.loop_expression;

        if (!expression) {
            throw new Error("EXPRESSION loop missing loop_type_expression");
        }

        if (!data.rpa_params || data.rpa_params.length === 0) {
            throw new Error("EXPRESSION loop requires rpa_params to be provided");
        }

        logger.info("EXPRESSION loop: Evaluating expression", {
            request_id: data.request_id,
            expression,
            available_params: data.rpa_params.map(p => p.name)
        });

        // Evaluate expression to get the loop count
        const loopValue = await evaluateExpression(expression, page, data.rpa_params);

        logger.info("EXPRESSION loop: Expression evaluated", {
            request_id: data.request_id,
            expression,
            result: loopValue,
            resultType: typeof loopValue
        });

        // Convert to number and get iteration count
        const iterationCount = typeof loopValue === 'number'
            ? Math.ceil(loopValue)
            : Math.ceil(Number(loopValue));

        if (isNaN(iterationCount) || iterationCount <= 0) {
            throw new Error(`Expression must evaluate to a positive number. Got: ${loopValue}`);
        }

        logger.info("EXPRESSION loop: Starting iterations", {
            request_id: data.request_id,
            total_iterations: iterationCount,
            expression_result: loopValue
        });

        for (let i = 0; i < iterationCount; i++) {
            if (i <= lastCompletedIteration) {
                logger.info(`Skipping completed loop iteration ${i + 1}/${iterationCount}`, {
                    request_id: data.request_id
                });
                continue;
            }

            logger.info(`EXPRESSION Loop iteration ${i + 1}/${iterationCount}`, {
                request_id: data.request_id
            });

            await executeSubFlow(i, "", page, [page]);
            updateLoopProgress(data.request_id, step.id, i);
        }
    }

    logger.info("LOOP step completed", {
        request_id: data.request_id,
        rpa_id: data.id
    });
}
