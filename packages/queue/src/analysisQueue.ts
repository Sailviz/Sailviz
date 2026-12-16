import { Queue, QueueEvents } from "bullmq";
import { redis } from "./redis.js";
import * as config from "./config.js";

const ANALYSIS_QUEUE_NAME = config.QUEUE_NAME_PREFIX + "analyseActivity";

export const analysisQueue = new Queue(ANALYSIS_QUEUE_NAME, {
  connection: redis,
});

let analysisQueueEvents: QueueEvents | null = null;

/**
 * Completion events for analysis jobs, so a caller can wait for a job to finish.
 * Created on first use (on its own connection, as it blocks while listening),
 * so processes that only add jobs, or only run them, don't open it.
 */
export function getAnalysisQueueEvents(): QueueEvents {
  if (!analysisQueueEvents) {
    analysisQueueEvents = new QueueEvents(ANALYSIS_QUEUE_NAME, {
      connection: redis.duplicate(),
    });
  }
  return analysisQueueEvents;
}
