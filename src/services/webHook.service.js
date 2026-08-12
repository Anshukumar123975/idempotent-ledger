import { withTransaction } from "../db/transaction.js";
import { executeTransfer } from "./ledger.service.js";

const isPositiveInteger = (value) => Number.isInteger(value) && value > 0;

const validateWebhookEvent = (event) => {
    if(!event || typeof event !== "object"){
        throw new Error("Malformed webhook event");
    }
    const {event: eventType, gatewayPaymentId, sourceAccountId, destinationAccountId, amount} = event;

    if(!eventType || !gatewayPaymentId){
        throw new Error("Webhook event and gatewayPaymentId are required");
    }

    if(!["payment.succeeded", "payment.failed"].includes(eventType)){
        throw new Error(`Unsupported webhook event: ${eventType}`);
    }

    if(!isPositiveInteger(amount)){
        throw new Error("Amount must be a positive integer");
    }

    if(sourceAccountId === destinationAccountId){
        throw new Error("Source and destination accounts should be different");
    }

    return {
        eventType,
        gatewayPaymentId,
        sourceAccountId,
        destinationAccountId,
        amount
    };
};

export const processWebhookEvent = async (event) => {
    const {
        eventType,
        gatewayPaymentId,
        sourceAccountId,
        destinationAccountId,
        amount
    } = validateWebhookEvent(event);

    const idempotencyKey = `gateway-${gatewayPaymentId}`;

    return withTransaction(async (client) => {
        const insertResult = await client.query(
            `
            INSERT INTO transactions (
                idempotency_key,
                gateway_payment_id,
                status
            )
            VALUES ($1, $2, 'pending')
            ON CONFLICT (idempotency_key)
            DO NOTHING
            RETURNING id, idempotency_key, gateway_payment_id, status, created_at;
            `,
            [idempotencyKey, gatewayPaymentId]
        );
        let transaction = insertResult.rows[0];
        if(!transaction){
            const existingResult = await client.query(
                `
                SELECT
                    id,
                    idempotency_key,
                    gateway_payment_id,
                    status,
                    created_at
                FROM transactions
                WHERE idempotency_key = $1
                FOR UPDATE;
                `,
                [idempotencyKey]
            );

            if (existingResult.rows.length === 0) {
                throw new Error(
                    "Transaction disappeared after idempotency conflict"
                );
            }
            transaction = existingResult.rows[0];
        }
        if(eventType === "payment.succeeded"){
            if(transaction.status === "completed"){
                return transaction;
            }
            return await executeTransfer(client, {
                transactionId: transaction.id,
                sourceAccountId,
                destinationAccountId,
                amount
            });
        }
        if(eventType === "payment.failed"){
            if(transaction.status==="failed" || transaction.status==="completed"){
                return transaction;
            }
            const result = await client.query(
                `
                UPDATE transactions
                SET status = 'failed'
                WHERE id = $1
                RETURNING id, idempotency_key, gateway_payment_id, status, created_at;
                `,
                [transaction.id]
            );
            return result.rows[0];
        }

        throw new Error(`Unsupported webhook event: ${eventType}`);
    });
};
