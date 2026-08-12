ALTER TABLE transactions
ADD COLUMN source_account_id UUID,
ADD COLUMN destination_account_id UUID;

ALTER TABLE transactions
ADD CONSTRAINT transactions_source_account_fkey
FOREIGN KEY (source_account_id)
REFERENCES accounts(id);

ALTER TABLE transactions
ADD CONSTRAINT transactions_destination_account_fkey
FOREIGN KEY (destination_account_id)
REFERENCES accounts(id);

ALTER TABLE transactions
ADD CONSTRAINT transactions_different_accounts_check
CHECK (source_account_id <> destination_account_id);