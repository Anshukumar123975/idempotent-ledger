import "dotenv/config";
import webhookQueue from "./webHook.queue.js";

const job = await webhookQueue.add("test-webhook", {
    message: "Hello from webhook queue"
});

console.log("Job added:", job.id);

process.exit(0);