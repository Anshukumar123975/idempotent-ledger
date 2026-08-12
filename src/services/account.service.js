import pool from "../db/pool.js";

export const createAccount = async(req, res) => {
    const {name, type} = req.body;
    try{
        if(!name || !type){
            return res.status(400).json({
                error: "Name and type are required"
            });
        }
        const result = await pool.query(
            `
            INSERT INTO accounts (name, type)
            VALUES ($1, $2)
            RETURNING id, name, type, created_at;
            `,
            [name, type]
        );
        return res.status(201).json({
            account: result.rows[0]
        });
    }
    catch(error){
        console.log(error);
        return res.status(500).json({
            error: 'Internal server error'
        });
    }
}

export const getAccount = async(req, res) => {
    try{
        const {id} = req.params;
        const result = await pool.query(
            `
            SELECT id, name, type, created_at
            FROM accounts
            WHERE id = $1;
            `,
            [id]
        );
        if(result.rows.length===0){
            return res.status(404).json({
                error: 'Account not found'
            });
        }
        return res.status(200).json({
            account: result.rows[0]
        });
    }
    catch(error){
        console.log(error);
        return res.status(500).json({
            error: 'Internal server error'
        });
    }
}

export const getAccountBalance = async (req, res) => {
    try{
        const {id} = req.params;
        const accountResult = await pool.query(
            `
            SELECT id, name, type
            FROM accounts
            WHERE id = $1;
            `,
            [id]
        );
        if(accountResult.rows.length===0){
            return res.status(404).json({
                error: "Account not found"
            });
        }
        const balanceResult = await pool.query(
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
            ) AS balance
            FROM ledger_entries
            WHERE account_id = $1;
            `,
            [id]
        );
        const balance = Number(
            balanceResult.rows[0].balance
        );
        return res.status(200).json({
            accountId: id,
            balance,
            currency: "INR"
        });
    } 
    catch(error){
        console.error(error);
        return res.status(500).json({
            error: "Internal server error"
        });
    }
};