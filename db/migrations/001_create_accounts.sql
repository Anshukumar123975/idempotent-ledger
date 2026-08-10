CREATE TABLE accounts(
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    type TEXT NOT NULL
        CHECK(
            type IN (
                'customer',
                'merchant',
                'platform_fees'
            )
        ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);