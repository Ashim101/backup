import { Page, Frame } from "puppeteer-core";
import logger from "./logger";
import { RpaParams } from "../dto/execute-rpa-dto";
import { findSelectorInFrames } from "./execute-step";

const VARIABLE_REGEX = /\{\{(\w+)\}\}/g;

type EvaluationResult = string | number | boolean | null;
type VariableContext = Record<string, EvaluationResult>;

/**
 * Extracts raw value from the page using the parameter selector
 */
async function extractParamValue(page: Page, param: RpaParams): Promise<string> {
    const formattedSelector = param.selector.startsWith('xpath=')
        ? param.selector
        : `xpath=${param.selector}`;

    logger.info("Extracting param value", {
        name: param.name,
        selector: formattedSelector
    });

    // Try main page first
    let context: Page | Frame = page;
    let element = await page.$(formattedSelector).catch(() => null);

    // If not found, search iframes
    if (!element) {
        context = await findSelectorInFrames(page, formattedSelector, 60000);
        element = await context.$(formattedSelector);
    }

    if (!element) {
        throw new Error(`Element not found for param "${param.name}" with selector: ${param.selector}`);
    }

    // Get innerHTML or innerText
    const rawValue = await element.evaluate((el: Element) => {
        return (el as HTMLElement).innerText || el.textContent || '';
    });

    logger.info("Extracted raw value", {
        param: param.name,
        rawValue
    });

    return rawValue;
}

/**
 * Applies user-defined formatting to the extracted value
 */
function formatValue(value: string, formattingCode?: string | null): EvaluationResult {
    if (!formattingCode) {
        return value;
    }

    try {
        let code = formattingCode.trim();

        // Auto-fix: If code doesn't start with 'return', add it
        if (!code.startsWith('return')) {
            code = `return ${code}`;
        }

        // Create a function that receives 'value' as parameter
        const formatter = new Function('value', code);
        const formattedValue = formatter(value);

        return formattedValue as EvaluationResult;
    } catch (err) {
        throw new Error(`Formatting failed: ${(err as Error).message}`);
    }
}

/**
 * Extracts variable names from the expression string
 */
function extractVariables(expression: string): string[] {
    const variables: string[] = [];
    let match;
    // Reset regex state
    VARIABLE_REGEX.lastIndex = 0;
    while ((match = VARIABLE_REGEX.exec(expression)) !== null) {
        variables.push(match[1]);
    }
    return variables;
}

/**
 * Replaces variables in the expression with their actual values
 */
function prepareExpression(expression: string, context: VariableContext): string {
    let evaluableExpression = expression;

    for (const [varName, value] of Object.entries(context)) {
        const regex = new RegExp(`\\{\\{${varName}\\}\\}`, 'g');

        // If value is string, wrap in quotes; otherwise use as-is
        const replacementValue = typeof value === 'string'
            ? `"${value.replace(/"/g, '\\"')}"`
            : String(value);

        evaluableExpression = evaluableExpression.replace(regex, replacementValue);
    }

    return evaluableExpression;
}

/**
 * Main entry point for expression evaluation
 */
export async function evaluateExpression(
    expression: string,
    page: Page,
    rpaParams: RpaParams[]
): Promise<EvaluationResult> {
    try {
        logger.info("Evaluating expression", { expression });

        // 1. Identify variables needed
        const variableNames = extractVariables(expression);

        if (variableNames.length === 0) {
            logger.warn("No variables found in expression, evaluating as-is");
            const evaluator = new Function(`return ${expression}`);
            return evaluator() as EvaluationResult;
        }

        // 2. Extract and format values for each variable
        const variableContext: VariableContext = {};

        for (const varName of variableNames) {
            // Find matching param
            const param = rpaParams.find(p => p.name === varName || p.slug === varName);

            if (!param) {
                throw new Error(`Parameter "${varName}" not found in rpa_params. Available params: ${rpaParams.map(p => p.name).join(', ')}`);
            }

            // Extract raw value
            const rawValue = await extractParamValue(page, param);

            // Format value
            try {
                const formattedValue = formatValue(rawValue, param.formatting);
                variableContext[varName] = formattedValue;

                logger.info("Variable processed", {
                    variable: varName,
                    value: formattedValue,
                    type: typeof formattedValue
                });
            } catch (err) {
                logger.error("Formatting error", { param: param.name, error: err });
                throw err;
            }
        }

        // 3. Prepare and evaluate final expression
        const evaluableExpression = prepareExpression(expression, variableContext);

        logger.info("Expression prepared for evaluation", {
            original: expression,
            evaluable: evaluableExpression,
            context: variableContext
        });

        // Evaluate the final expression
        const evaluator = new Function(`return ${evaluableExpression}`);
        const result = evaluator();

        logger.info("Expression evaluated", {
            expression,
            result,
            resultType: typeof result
        });

        return result as EvaluationResult;

    } catch (err) {
        logger.error("Expression evaluation failed", {
            expression,
            error: (err as Error).message,
            stack: (err as Error).stack
        });
        throw err;
    }
}

/**
 * Evaluate multiple expressions in a loop context
 */
export async function evaluateExpressionArray(
    expressions: string[],
    page: Page,
    rpaParams: RpaParams[]
): Promise<EvaluationResult[]> {
    const results: EvaluationResult[] = [];
    for (const expr of expressions) {
        const result = await evaluateExpression(expr, page, rpaParams);
        results.push(result);
    }
    return results;
}
