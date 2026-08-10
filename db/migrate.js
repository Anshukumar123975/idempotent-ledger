import {readdir, readFile} from "node:fs/promises"
import path from "path"
import { fileURLToPath } from "url"
import pg from "pg"
import dotenv from "dotenv"

dotenv.config();

const {Client} = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const migrationsDir = path.join(__dirname, 'migrations');

const client = new Client({
    host: process.env.DATABASE_HOST,
    port: Number(process.env.DATABASE_PORT),
    database: process.env.DATABASE_NAME,
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
});

async function migrate() {
    await client.connect();

    try{
        await client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations(
                id SERIAL PRIMARY KEY,
                filename TEXT NOT NULL UNIQUE,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );  
        `);

        const files = await readdir(migrationsDir);

        const migrationFiles = files
            .filter((file) => file.endsWith('sql'))
            .sort();

        const result = await client.query(`
            SELECT filename
            FROM schema_migrations
            ORDER BY filename;
        `)

        const appliedMigrations = new Set(
            result.rows.map((row) => row.filename)
        );

        for (const filename of migrationFiles) {
            if (appliedMigrations.has(filename)) {
                continue;
            }

            console.log(`Running migration: ${filename}`);

            const filePath = path.join(migrationsDir, filename);
            const sql = await readFile(filePath, 'utf8');

            await client.query('BEGIN');

            try {
                await client.query(sql);

                await client.query(
                    `
                    INSERT INTO schema_migrations (filename)
                    VALUES ($1);
                    `,
                    [filename]
                );

                await client.query('COMMIT');

                console.log(`Applied: ${filename}`);
            } catch (error) {
                await client.query('ROLLBACK');

                console.error(`Failed: ${filename}`);
                throw error;
            }
        }

        console.log('Database migrations completed.');
    } finally {
        await client.end();
    }
}

migrate().catch((error) => {
    console.error(error);
    process.exit(1);
});