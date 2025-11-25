import { Page } from "puppeteer-core";
import { evaluateExpression } from "./expression-evaluator";
import { RpaParams } from "../dto/execute-rpa-dto";

// Mock Page object
const mockPage = {
    $: async (selector: string) => {
        if (selector.includes("not-found")) return null;
        return {
            evaluate: async (fn: any) => {
                if (selector.includes("price")) return "$1,234.56";
                if (selector.includes("count")) return "100";
                if (selector.includes("text")) return "Hello World";
                return "10";
            }
        };
    },
    frames: () => [],
    url: () => "http://localhost",
} as unknown as Page;

async function runTests() {
    console.log("Starting Expression Evaluator Tests...");

    const params: RpaParams[] = [
        {
            name: "price",
            slug: "price",
            selector: "#price",
            formatting: "return parseFloat(value.replace(/[^0-9.]/g, ''))",
            rpa_id: "test"
        },
        {
            name: "count",
            slug: "count",
            selector: "#count",
            rpa_id: "test"
        },
        {
            name: "raw_price",
            slug: "raw_price",
            selector: "#price",
            rpa_id: "test"
        }
    ];

    try {
        // Test 1: Simple Math
        console.log("\nTest 1: Simple Math ({{count}} / 10)");
        const result1 = await evaluateExpression("{{count}} / 10", mockPage, params);
        console.log("Result:", result1);
        if (result1 === 10) console.log("✅ PASS");
        else console.error("❌ FAIL");

        // Test 2: Formatting
        console.log("\nTest 2: Formatting ({{price}} * 2)");
        const result2 = await evaluateExpression("{{price}} * 2", mockPage, params);
        console.log("Result:", result2);
        if (result2 === 2469.12) console.log("✅ PASS");
        else console.error("❌ FAIL");

        // Test 3: Raw Value (no formatting)
        console.log("\nTest 3: Raw Value ({{raw_price}})");
        const result3 = await evaluateExpression("{{raw_price}}", mockPage, params);
        console.log("Result:", result3);
        if (result3 === "$1,234.56") console.log("✅ PASS");
        else console.error("❌ FAIL");

        // Test 4: Complex Expression
        console.log("\nTest 4: Complex Expression (Math.max({{count}}, 50))");
        const result4 = await evaluateExpression("Math.max({{count}}, 50)", mockPage, params);
        console.log("Result:", result4);
        if (result4 === 100) console.log("✅ PASS");
        else console.error("❌ FAIL");

    } catch (error) {
        console.error("Test failed with error:", error);
    }
}

runTests();
