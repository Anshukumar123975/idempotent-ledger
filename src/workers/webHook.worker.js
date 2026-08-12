import { Worker } from "bullmq";
import dotenv from "dotenv";
import { processWebhookEvent } from "../services/webHook.service.js";

dotenv.config();

const connection = {
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT)
};

const worker = new Worker(
    "webhook-events",
    async (job) => {
        console.log(`Processing webhook job ${job.id}`);
        const result = await processWebhookEvent(job.data);
        console.log("Webhook processed:", result);
        return result;
    },
    {
        connection,
        concurrency: 1
    }
);

worker.on("completed", (job) => {
    console.log(`Job ${job.id} completed`);
});

worker.on("failed", (job, error) => {
    console.error(`Job ${job?.id} failed:`, error);
});

console.log("Webhook worker started");

export default worker;