import crypto from "node:crypto";
import { withTransaction } from "../db/transaction.js";
import { executeTransfer } from "./ledger.service.js";

export const createTransfer = async(req, res) => {
    try{
        const {sourceAccountId, destinationAccountId, amount} = req.body;
        const   idempotencyKey = req.headers["idempotency-key"];
        if(!sourceAccountId || !destinationAccountId || !amount){
            return res.status(400).json({
                error: "sourceAccountId, destinationAccountId and amount are required"
            });
        }
        if(!idempotencyKey){
            return res.status(400).json({
                error: "Idempotency-Key header is required"
            })
        }
        if(sourceAccountId===destinationAccountId){
            return res.status(400).json({
                error: "Source and destination accounts should be different"
            })
        }
        if(!Number.isInteger(amount) || amount<=0){
            return res.status(400).json({
                error: "Amount must be a positive integer"
            });
        }
        const transaction = await withTransaction(async(client) => {
            const transactionResult = await client.query(
                `
                INSERT INTO transactions (
                    idempotency_key,
                    status
                )
                VALUES ($1, 'pending')
                ON CONFLICT (idempotency_key)
                DO NOTHING
                RETURNING id, idempotency_key, status, created_at;
                `,
                [idempotencyKey]
            );
            if(transactionResult.rows.length===0){
                const existingResult =
                    await client.query(
                        `
                        SELECT
                            id,
                            idempotency_key,
                            status,
                            created_at
                        FROM transactions
                        WHERE idempotency_key = $1;
                        FOR UPDATE;
                        `,
                        [idempotencyKey]
                    );
                if(existingResult.rows.length===0){
                    throw new Error(
                        "Transaction disappeared after idempotency conflict"
                    );
                }
                return existingResult.rows[0];
            }
            const transaction = transactionResult.rows[0];
            return await executeTransfer(
                client,
                {
                    transactionId: transaction.id,
                    sourceAccountId,
                    destinationAccountId,
                    amount
                }
            )
        });
        return res.status(201).json({
            transaction
        });
    }
    catch(error){
        console.error(error);
        if(error.message==="One or both accounts not found"){
            return res.status(404).json({
                error: error.message
            });
        }
        return res.status(500).json({
            error: "Internal server error"
        });
    }
};