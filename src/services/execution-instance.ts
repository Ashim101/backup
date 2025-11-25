import { rpa, RpaParams } from "../dto/execute-rpa-dto";
import { initialize, queue, idle } from "../utils/cluster-manager";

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

export type ExecuteRpaProps = {
    startUrl: rpa["start_url"];
    navigationSteps: rpa["navigation"];
    flows: rpa["flows"];
    id: string;
    request_id: string;
    name: string;
    rpa_params?: RpaParams[];
};
const executionInstance = async ({ flows, id, name, navigationSteps, request_id, startUrl, rpa_params }: ExecuteRpaProps): Promise<void> => {
    // Initialize cluster (only happens once due to lock in cluster-manager)
    await initialize<RpaTaskData>();

    // Queue the task
    await queue({ id, startUrl, navigationSteps, flows, request_id, name, rpa_params });

    // Wait for completion
    await idle();
};

/**
 * Get steps in execution order by following flows
 */
export function getSteps(steps: rpa["navigation"], flows: rpa["flows"]) {
    const start = steps.find(s => s.IsInitial);
    if (!start) throw new Error("No initial step");

    const endStep = steps.find(s => s.IsFinal);
    if (!endStep) throw new Error("No final step");

    const result = [start];
    let current = start;

    while (!current.IsFinal && result.length < 100) {
        const next = flows?.find(f => f.from_Step_id === current.ID);
        if (!next) break;
        const step = steps.find(s => s.ID === next.to_Step_id);
        if (!step) break;
        result.push(step);
        current = step;
    }

    return result;
}

/**
 * Get steps between from_id and to_id for loop execution
 */
export function getSubFlowSteps(
    steps: rpa["navigation"],
    flows: rpa["flows"],
    fromId: string,
    toId: string
): rpa["navigation"] {
    const startStep = steps.find(s => s.ID === fromId);
    if (!startStep) throw new Error(`Start step not found: ${fromId}`);

    const result: rpa["navigation"] = [startStep];
    let current = startStep;

    while (current.ID !== toId && result.length < 100) {
        const next = flows?.find(f => f.from_Step_id === current.ID);
        if (!next) break;
        const step = steps.find(s => s.ID === next.to_Step_id);
        if (!step) break;
        result.push(step);
        current = step;
    }

    return result;
}

export default executionInstance;
