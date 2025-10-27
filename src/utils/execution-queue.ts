// import logger from "./logger.js";
// import executionInstance from "../services/execution-instance.js";
// import { rpa } from "../dto/execute-rpa-dto.js";

// interface QueueItem {
//     id: string;
//     startUrl: string;
//     navigation: rpa["navigation"];
//     flows: rpa["flows"];
// }

// class ExecutionQueue {`
//     private queue: QueueItem[] = [];
//     private activeExecutions: number = 0;
//     private readonly MAX_CONCURRENT = 5;
//     private processing: boolean = false;

//     /**
//      * Add a new RPA task to the queue
//      */
//     enqueue(item: QueueItem): void {
//         this.queue.push(item);
//         logger.info(`📝 Task ${item.id} added to queue. Queue size: ${this.queue.length}, Active: ${this.activeExecutions}`);

//         // Try to process the queue
//         this.processQueue();
//     }

//     /**
//      * Get current queue status
//      */
//     getStatus() {
//         return {
//             queueSize: this.queue.length,
//             activeExecutions: this.activeExecutions,
//             availableSlots: this.MAX_CONCURRENT - this.activeExecutions
//         };
//     }

//     /**
//      * Process the queue - take up to 5 tasks and execute them in parallel
//      */
//     private async processQueue(): Promise<void> {
//         // Prevent concurrent processing
//         if (this.processing) {
//             return;
//         }

//         // Check if we have capacity and items in queue
//         if (this.activeExecutions >= this.MAX_CONCURRENT || this.queue.length === 0) {
//             return;
//         }

//         this.processing = true;

//         try {
//             // Calculate how many tasks we can take
//             const availableSlots = this.MAX_CONCURRENT - this.activeExecutions;
//             const tasksToProcess = Math.min(availableSlots, this.queue.length);

//             if (tasksToProcess === 0) {
//                 this.processing = false;
//                 return;
//             }

//             // Dequeue tasks
//             const tasks = this.queue.splice(0, tasksToProcess);
//             this.activeExecutions += tasksToProcess;

//             logger.info(`🚀 Processing ${tasksToProcess} tasks in parallel. Active: ${this.activeExecutions}, Queue: ${this.queue.length}`);

//             // Execute tasks in parallel WITHOUT awaiting
//             // Each task will call processQueue() when it finishes
//             tasks.forEach(task => this.executeTask(task));

//         } finally {
//             this.processing = false;
//         }
//     }

//     /**
//      * Execute a single task and handle completion
//      */
//     private async executeTask(task: QueueItem): Promise<void> {
//         try {
//             logger.info(`▶️  Starting execution: ${task.id}`);

//             await executionInstance(task.startUrl, task.navigation, task.flows);

//             logger.info(`✅ Completed execution: ${task.id}`);
//         } catch (error: any) {
//             logger.error(`❌ Failed execution: ${task.id} - ${error.message}`);
//         } finally {
//             // Decrement active count
//             this.activeExecutions--;

//             logger.info(`📊 Execution finished. Active: ${this.activeExecutions}, Queue: ${this.queue.length}`);

//             // Try to process next batch
//             this.processQueue();
//         }
//     }
// }

// // Export singleton instance
// export const executionQueue = new ExecutionQueue();
