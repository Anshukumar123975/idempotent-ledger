CREATE TABLE transactions(
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL
        CHECK(
            status IN(
                'pending',
                'completed',
                'failed',
                'reversed'
            )
        ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);