export const executeTransfer = async(
    client,
    {transactionId, sourceAccountId, destinationAccountId, amount}
) => {
    const accountResult = await client.query(
        `
        SELECT id, name, type
        FROM accounts
        WHERE id IN ($1, $2)
        ORDER BY id
        FOR UPDATE;
        `,
        [
            sourceAccountId,
            destinationAccountId
        ]
    );
    if(accountResult.rows.length!==2){
        throw new Error("One or both accounts not found");
    }
    await client.query(
        `
        INSERT INTO ledger_entries (
            transaction_id,
            account_id,
            amount,
            direction
        )
        VALUES ($1, $2, $3, 'debit');
        `,
        [
            transactionId,
            sourceAccountId,
            amount
        ]
    );
    await client.query(
        `
        INSERT INTO ledger_entries (
            transaction_id,
            account_id,
            amount,
            direction
        )
        VALUES ($1, $2, $3, 'credit');
        `,
        [
            transactionId,
            destinationAccountId,
            amount
        ]
    );
    const balanceResult = await client.query(
        `
        SELECT COALESCE(
            SUM(
                CASE
                    WHEN direction = 'credit'
                        THEN amount
                    WHEN direction = 'debit'
                        THEN -amount
                END
            ),
            0
        ) AS net_amount
        FROM ledger_entries
        WHERE transaction_id = $1;
        `,
        [transactionId]
    );
    const netAmount = Number(
        balanceResult.rows[0].net_amount
    );
    if(netAmount!==0){
        throw new Error(
            `Transaction ${transactionId} is not balanced`
        );
    }
    const completedResult = await client.query(
        `
        UPDATE transactions
        SET status = 'completed'
        WHERE id = $1
        RETURNING
            id,
            idempotency_key,
            status,
            created_at;
        `,
        [transactionId]
    );
    return completedResult.rows[0];
};