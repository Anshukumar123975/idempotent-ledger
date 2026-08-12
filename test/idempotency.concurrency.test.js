import crypto from "node:crypto";
import app from "../src/app.js";
import pool from "../src/db/pool.js";

describe("Idempotency concurrency", () => {

    let server;
    let sourceAccountId;
    let destinationAccountId;

    beforeAll(async() => {

        server = app.listen(0);

        const sourceResult = await pool.query(
            `
            INSERT INTO accounts (name, type)
            VALUES ($1, $2)
            RETURNING id;
            `,
            [
                `test-customer-${crypto.randomUUID()}`,
                "customer"
            ]
        );

        sourceAccountId = sourceResult.rows[0].id;
        const destinationResult = await pool.query(
            `
            INSERT INTO accounts (name, type)
            VALUES ($1, $2)
            RETURNING id;
            `,
            [
                `test-merchant-${crypto.randomUUID()}`,
                "merchant"
            ]
        );
        destinationAccountId = destinationResult.rows[0].id;
    });

    afterAll(async() => {
        await new Promise((resolve) => {
            server.close(resolve);
        });
        await pool.end();
    });

    test(
        "10 simultaneous requests with the same idempotency key create only one transaction",
        async() => {

            const idempotencyKey = `concurrent-${crypto.randomUUID()}`;

            const port = server.address().port;

            const url = `http://localhost:${port}/transfers`;

            const requestBody = {
                sourceAccountId,
                destinationAccountId,
                amount: 5000
            };

            const requests = Array.from(
                {length: 10},
                () => {
                    return fetch(url, {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                            "Idempotency-Key":
                                idempotencyKey
                        },
                        body: JSON.stringify(
                            requestBody
                        )
                    });
                }
            );

            const responses = await Promise.all(requests);

            expect(
                responses.every(
                    (response) => response.ok
                )
            ).toBe(true);

            const responseBodies = await Promise.all(responses.map((response) => response.json()));

            const transactionIds = responseBodies.map((body) => body.transaction.id);

            const uniqueTransactionIds = new Set(transactionIds);

            expect(
                uniqueTransactionIds.size
            ).toBe(1);

            const transactionResult = await pool.query(
                `
                SELECT id
                FROM transactions
                WHERE idempotency_key = $1;
                `,
                [idempotencyKey]
            );

            expect(
                transactionResult.rows.length
            ).toBe(1);

            const transactionId = transactionResult.rows[0].id;

            const ledgerResult = await pool.query(
                `
                SELECT
                    id,
                    account_id,
                    amount,
                    direction
                FROM ledger_entries
                WHERE transaction_id = $1;
                `,
                [transactionId]
            );

            expect(
                ledgerResult.rows.length
            ).toBe(2);

            const directions = ledgerResult.rows.map((entry) => entry.direction );

            expect(
                directions
            ).toContain("debit");

            expect(
                directions
            ).toContain("credit");

            expect(
                ledgerResult.rows.every(
                    (entry) =>
                        Number(entry.amount) === 5000
                )
            ).toBe(true);
        }
    );
});