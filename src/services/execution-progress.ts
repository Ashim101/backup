import logger from "../utils/logger";

interface TaskProgress {
    loopProgress: Map<string, number>; // stepId -> last completed iteration index
}

// Module-level state acts as singleton
const progress: Map<string, TaskProgress> = new Map();

/**
 * Initialize progress tracking for a request
 */
export function initProgress(requestId: string) {
    if (!progress.has(requestId)) {
        progress.set(requestId, {
            loopProgress: new Map()
        });
        logger.info("Initialized execution progress tracking", { requestId });
    }
}

/**
 * Get the last completed iteration index for a loop step
 * Returns -1 if no iterations have been completed
 */
export function getLoopProgress(requestId: string, stepId: string): number {
    const taskProgress = progress.get(requestId);
    if (!taskProgress) return -1;

    return taskProgress.loopProgress.get(stepId) ?? -1;
}

/**
 * Update the completed iteration index for a loop step
 */
export function updateLoopProgress(requestId: string, stepId: string, iteration: number) {
    const taskProgress = progress.get(requestId);
    if (taskProgress) {
        taskProgress.loopProgress.set(stepId, iteration);
        logger.info("Updated loop progress", { requestId, stepId, iteration });
    }
}

/**
 * Clear progress for a request
 */
export function clearProgress(requestId: string) {
    progress.delete(requestId);
    logger.info("Cleared execution progress", { requestId });
}
