import express from "express";
import crypto from "node:crypto";
import webHookQueue from "../queues/webHook.queue.js";

const router = express.Router();

router.post("/gateway", async (req, res) => {
    try{
        const signature = req.headers["x-webhook-signature"];
        if(!signature){
            return res.status(401).json({
                error: "Missing webhook signature"
            });
        }

        const rawBody = req.body;
        const expectedSignature = crypto
            .createHmac("sha256", process.env.WEBHOOK_SECRET)
            .update(rawBody)
            .digest("hex");

        let event;
        try{
            event = JSON.parse(rawBody.toString());
        } 
        catch(parseError){
            return res.status(400).json({
                error: "Malformed webhook payload"
            });
        }

        const receivedBuffer = Buffer.from(signature, "hex");
        const expectedBuffer = Buffer.from(expectedSignature, "hex");

        if(receivedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(receivedBuffer, expectedBuffer)){
            return res.status(401).json({
                error: "Invalid webhook signature"
            });
        }
        await webHookQueue.add("gateway-event", event);
        return res.status(200).json({
            received: true
        });
    } 
    catch(error){
        console.error(error);
        return res.status(500).json({
            error: "Internal server error"
        });
    }
});

export default router;