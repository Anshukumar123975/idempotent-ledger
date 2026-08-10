CREATE TABLE ledger_entries(
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NOT NULL REFERENCES transactions(id),
    account_id UUID NOT NULL REFERENCES accounts(id),
    amount BIGINT NOT NULL CHECK (amount>0),
    direction TEXT NOT NULL
        CHECK(
            direction IN(
                'debit',
                'credit'
            )
        ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);