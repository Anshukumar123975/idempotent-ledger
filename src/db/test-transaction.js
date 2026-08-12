import pool from './pool.js';
import { withTransaction } from './transaction.js';

async function testTransaction() {
    try {
        const result = await withTransaction(async (client) => {
            const queryResult = await client.query(
                'SELECT NOW() AS current_time'
            );
            return queryResult.rows[0];
        });
        console.log('Transaction committed successfully.');
        console.log(result);
    } 
    catch (error) {
        console.error('Transaction failed:', error);
    } 
    finally {
        await pool.end();
    }
}

testTransaction();