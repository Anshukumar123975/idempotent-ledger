import { Queue } from "bullmq";
import dotenv from "dotenv"

dotenv.config();

const connection = {
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT)
};

const webHookQueue = new Queue("webhook-events", {
    connection,
    defaultJobOptions: {
        attempts: 3,
        backoff: {
            type: "exponential",
            delay: 1000
        },
        removeOnComplete: false,
        removeOnFail: false
    }
});

export default webHookQueue;