import { rpa } from "../dto/execute-rpa-dto.js";
import { initialize, queue, idle } from "../utils/cluster-manager.js";

interface RpaTaskData {
    id: string;
    startUrl: string;
    navigationSteps: rpa["navigation"];
    flows: rpa["flows"];
}

/**
 * Execute RPA automation
 * Just ensure cluster is ready and queue the task
 */
const executionInstance = async (
    startUrl: rpa["start_url"],
    navigationSteps: rpa["navigation"],
    flows: rpa["flows"],
    id: string = `rpa-${Date.now()}`
): Promise<void> => {
    // Initialize cluster (only happens once due to lock in cluster-manager)
    await initialize<RpaTaskData>();

    // Queue the task
    await queue({ id, startUrl, navigationSteps, flows });

    // Wait for completion
    await idle();
};

/**
 * Get steps in execution order by following flows
 */
export function getSteps(steps: rpa["navigation"], flows: rpa["flows"]) {
    const start = steps.find(s => s.IsInitial);
    if (!start) throw new Error("No initial step");

    const result = [start];
    let current = start;

    while (!current.IsFinal && result.length < 100) {
        const next = flows.find(f => f.from_Step_id === current.ID);
        if (!next) break;
        const step = steps.find(s => s.ID === next.to_Step_id);
        if (!step) break;
        result.push(step);
        current = step;
    }

    return result;
}

export default executionInstance;
