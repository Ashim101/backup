import { newRpa, RpaParams } from "../dto/execute-rpa-dto";
import { initialize, queue, idle } from "../utils/cluster-manager";

interface RpaTaskData {
    id: string;
    startUrl: string;
    navigationSteps: newRpa["navigation"];
    flows: newRpa["flows"];
}

/**
 * Execute RPA automation
 * Just ensure cluster is ready and queue the task
 */

export type ExecuteRpaProps = {
    startUrl: string;
    navigationSteps: newRpa["navigation"];
    flows: newRpa["flows"];
    id: string;
    request_id: string;
    name: string;
    rpa_params?: RpaParams[];
    jobId?: string; // Optional job ID for sumo-config status updates
};
const executionInstance = async ({ flows, id, name, navigationSteps, request_id, startUrl, rpa_params, jobId }: ExecuteRpaProps): Promise<void> => {
    // Initialize cluster (only happens once due to lock in cluster-manager)
    await initialize<RpaTaskData>();

    // Queue the task
    await queue({ id, startUrl, navigationSteps, flows, request_id, name, rpa_params, jobId });

    // Wait for completion
    await idle();
};

/**
 * Get steps in execution order by following flows
 */
export function getSteps(steps: newRpa["navigation"], flows: newRpa["flows"]): newRpa["navigation"] {
    const start = steps.find((s) => s.is_initial);
    if (!start) throw new Error("No initial step");

    const endStep = steps.find((s) => s.is_final);
    if (!endStep) throw new Error("No final step");

    const result: newRpa["navigation"] = [start];
    let current = start;

    while (!current.is_final && result.length < 100) {
        const currentId = current.id;
        const next = flows?.find((f) => f.from_step_id === currentId);
        if (!next) break;
        const nextToId = next.to_step_id;
        const step = steps.find((s) => s.id === nextToId);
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
    steps: newRpa["navigation"],
    flows: newRpa["flows"],
    fromId: string,
    toId: string
): newRpa["navigation"] {
    const startStep = steps.find((s) => s.id === fromId);
    if (!startStep) throw new Error(`Start step not found: ${fromId}`);

    const result: newRpa["navigation"] = [startStep];
    let current = startStep;

    while (current.id !== toId && result.length < 100) {
        const next = flows?.find((f) => f.from_step_id === current.id);
        if (!next) break;
        const step = steps.find((s) => s.id === next.to_step_id);
        if (!step) break;
        result.push(step);
        current = step;
    }

    return result;
}

export default executionInstance;
