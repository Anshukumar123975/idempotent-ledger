import crypto from "node:crypto";
import app from "../src/app.js";
import pool from "../src/db/pool.js";

const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || "test-webhook-secret";
process.env.WEBHOOK_SECRET = WEBHOOK_SECRET;
process.env.REDIS_HOST = process.env.REDIS_HOST || "127.0.0.1";
process.env.REDIS_PORT = process.env.REDIS_PORT || "6379";

let webHookQueue;
let worker;

const signPayload = (payload) => {
    return crypto
        .createHmac("sha256", WEBHOOK_SECRET)
        .update(payload)
        .digest("hex");
};

const waitFor = async (checkFn, timeout = 3000, interval = 100) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
        if (await checkFn()) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, interval));
    }
    throw new Error("Timed out waiting for condition");
};

const makeWebhookPayload = ({
    event = "payment.succeeded",
    gatewayPaymentId,
    sourceAccountId,
    destinationAccountId,
    amount
}) => {
    return JSON.stringify({
        event,
        gatewayPaymentId,
        sourceAccountId,
        destinationAccountId,
        amount
    });
};

let serverPort;

const sendWebhook = async (payload, signature) => {
    const response = await fetch(`http://localhost:${serverPort}/webhooks/gateway`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-webhook-signature": signature
        },
        body: payload
    });
    return response;
};

const createAccount = async (name, type) => {
    const result = await pool.query(
        `
        INSERT INTO accounts (name, type)
        VALUES ($1, $2)
        RETURNING id;
        `,
        [name, type]
    );
    return result.rows[0].id;
};

describe("Webhook integration", () => {
    let server;
    let sourceAccountId;
    let destinationAccountId;

    beforeAll(async () => {
        const { default: webHookQueueModule } = await import("../src/queues/webHook.queue.js");
        const { default: workerModule } = await import("../src/workers/webHook.worker.js");
        webHookQueue = webHookQueueModule;
        worker = workerModule;

        server = app.listen(0);
        serverPort = server.address().port;
        sourceAccountId = await createAccount(`source-${crypto.randomUUID()}`, "customer");
        destinationAccountId = await createAccount(`destination-${crypto.randomUUID()}`, "merchant");
    });

    beforeEach(async () => {
        await webHookQueue.drain();
        await webHookQueue.clean(0, "completed");
        await webHookQueue.clean(0, "failed");
        await pool.query("DELETE FROM ledger_entries;");
        await pool.query("DELETE FROM transactions;");
    });

    afterAll(async () => {
        await new Promise((resolve) => server.close(resolve));
        if (worker) {
            await worker.close();
        }
        if (webHookQueue) {
            await webHookQueue.close();
        }
        await pool.end();
    });

    test("valid webhook is accepted", async () => {
        const payload = makeWebhookPayload({
            gatewayPaymentId: `pay-${crypto.randomUUID()}`,
            sourceAccountId,
            destinationAccountId,
            amount: 1000
        });
        const signature = signPayload(payload);

        const response = await sendWebhook(payload, signature);

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ received: true });
    });

    test("invalid signature is rejected", async () => {
        const payload = makeWebhookPayload({
            gatewayPaymentId: `pay-${crypto.randomUUID()}`,
            sourceAccountId,
            destinationAccountId,
            amount: 1000
        });
        const response = await sendWebhook(payload, "bad-signature");

        expect(response.status).toBe(401);
        expect((await response.json()).error).toMatch(/Invalid webhook signature/i);
    });

    test("missing signature is rejected", async () => {
        const payload = makeWebhookPayload({
            gatewayPaymentId: `pay-${crypto.randomUUID()}`,
            sourceAccountId,
            destinationAccountId,
            amount: 1000
        });
        const response = await fetch(`http://localhost:${serverPort}/webhooks/gateway`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: payload
        });

        expect(response.status).toBe(401);
        expect((await response.json()).error).toMatch(/Missing webhook signature/i);
    });

    test("webhook reaches BullMQ", async () => {
        const payload = makeWebhookPayload({
            gatewayPaymentId: `pay-${crypto.randomUUID()}`,
            sourceAccountId,
            destinationAccountId,
            amount: 1500
        });
        const signature = signPayload(payload);

        const response = await sendWebhook(payload, signature);
        expect(response.status).toBe(200);

        await waitFor(async () => {
            const counts = await webHookQueue.getJobCounts(
                "waiting",
                "active",
                "completed",
                "failed",
                "delayed"
            );
            return counts.completed + counts.waiting + counts.active + counts.failed + counts.delayed > 0;
        });
    });

    test("successful webhook creates transaction and ledger entries", async () => {
        const gatewayPaymentId = `pay-${crypto.randomUUID()}`;
        const amount = 2000;
        const payload = makeWebhookPayload({
            gatewayPaymentId,
            sourceAccountId,
            destinationAccountId,
            amount
        });
        const signature = signPayload(payload);

        const response = await sendWebhook(payload, signature);
        expect(response.status).toBe(200);

        await waitFor(async () => {
            const result = await pool.query(
                `SELECT id, status FROM transactions WHERE gateway_payment_id = $1;`,
                [gatewayPaymentId]
            );
            return result.rows.length === 1 && result.rows[0].status === "completed";
        });

        const transactionResult = await pool.query(
            `SELECT id FROM transactions WHERE gateway_payment_id = $1;`,
            [gatewayPaymentId]
        );
        expect(transactionResult.rows).toHaveLength(1);

        const transactionId = transactionResult.rows[0].id;
        const ledgerResult = await pool.query(
            `SELECT account_id, amount, direction FROM ledger_entries WHERE transaction_id = $1;`,
            [transactionId]
        );

        expect(ledgerResult.rows).toHaveLength(2);
        expect(ledgerResult.rows.map((row) => row.direction).sort()).toEqual(["credit", "debit"]);
        expect(ledgerResult.rows.every((row) => Number(row.amount) === amount)).toBe(true);

        const balanceResult = await pool.query(
            `
            SELECT COALESCE(SUM(
                CASE WHEN direction = 'credit' THEN amount
                     WHEN direction = 'debit' THEN -amount
                END
            ), 0) AS net_amount
            FROM ledger_entries
            WHERE transaction_id = $1;
            `,
            [transactionId]
        );
        expect(Number(balanceResult.rows[0].net_amount)).toBe(0);
    });

    test("duplicate webhook does not create duplicate ledger entries", async () => {
        const gatewayPaymentId = `pay-${crypto.randomUUID()}`;
        const amount = 2500;
        const payload = makeWebhookPayload({
            gatewayPaymentId,
            sourceAccountId,
            destinationAccountId,
            amount
        });
        const signature = signPayload(payload);

        const responses = await Promise.all([
            sendWebhook(payload, signature),
            sendWebhook(payload, signature)
        ]);
        expect(responses.every((response) => response.status === 200)).toBe(true);

        await waitFor(async () => {
            const result = await pool.query(
                `SELECT id FROM transactions WHERE gateway_payment_id = $1;`,
                [gatewayPaymentId]
            );
            return result.rows.length === 1;
        });

        const transactionId = (await pool.query(
            `SELECT id FROM transactions WHERE gateway_payment_id = $1;`,
            [gatewayPaymentId]
        )).rows[0].id;

        const ledgerResult = await pool.query(
            `SELECT id FROM ledger_entries WHERE transaction_id = $1;`,
            [transactionId]
        );
        expect(ledgerResult.rows).toHaveLength(2);
    });

    test("10 simultaneous identical webhook deliveries create one financial transaction", async () => {
        const gatewayPaymentId = `pay-${crypto.randomUUID()}`;
        const amount = 3000;
        const payload = makeWebhookPayload({
            gatewayPaymentId,
            sourceAccountId,
            destinationAccountId,
            amount
        });
        const signature = signPayload(payload);

        const requests = Array.from({ length: 10 }, () => sendWebhook(payload, signature));
        const responses = await Promise.all(requests);
        expect(responses.every((response) => response.status === 200)).toBe(true);

        await waitFor(async () => {
            const result = await pool.query(
                `SELECT id FROM transactions WHERE gateway_payment_id = $1;`,
                [gatewayPaymentId]
            );
            return result.rows.length === 1;
        });

        const transactionId = (await pool.query(
            `SELECT id FROM transactions WHERE gateway_payment_id = $1;`,
            [gatewayPaymentId]
        )).rows[0].id;

        const ledgerResult = await pool.query(
            `SELECT id FROM ledger_entries WHERE transaction_id = $1;`,
            [transactionId]
        );
        expect(ledgerResult.rows).toHaveLength(2);
    });

    test("failed webhook does not create ledger entries", async () => {
        const gatewayPaymentId = `pay-${crypto.randomUUID()}`;
        const payload = makeWebhookPayload({
            event: "payment.failed",
            gatewayPaymentId,
            sourceAccountId,
            destinationAccountId,
            amount: 4000
        });
        const signature = signPayload(payload);

        const response = await sendWebhook(payload, signature);
        expect(response.status).toBe(200);

        await waitFor(async () => {
            const result = await pool.query(
                `SELECT status FROM transactions WHERE gateway_payment_id = $1;`,
                [gatewayPaymentId]
            );
            return result.rows.length === 1 && result.rows[0].status === "failed";
        });

        const transactionId = (await pool.query(
            `SELECT id FROM transactions WHERE gateway_payment_id = $1;`,
            [gatewayPaymentId]
        )).rows[0].id;

        const ledgerResult = await pool.query(
            `SELECT id FROM ledger_entries WHERE transaction_id = $1;`,
            [transactionId]
        );
        expect(ledgerResult.rows).toHaveLength(0);
    });
});
