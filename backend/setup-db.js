// Prepares the database named in backend/.env. Safe to run again: it never drops a table or deletes a row.
// Usage: npm run setup-db
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

const WHOLE_NUMBER_TYPES = ['tinyint', 'smallint', 'mediumint', 'int', 'bigint'];

async function setUpDatabase({ host, port, user, password, database }, log = console.log) {
    if (!database) throw new Error('MYSQL_DATABASE is not set. Copy .env.example to .env and fill it in first.');
    const db = await mysql.createConnection({ host, port, user, password });
    try {
        const [found] = await db.query('SELECT 1 FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [database]);
        if (!found.length) {
            await db.query('CREATE DATABASE IF NOT EXISTS ?? CHARACTER SET utf8mb4', [database]);
            log(`Created database ${database}.`);
        }
        await db.query('USE ??', [database]);

        const existing = new Set(await tableNames(db));
        const statements = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8')
            .replace(/^--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);
        for (const statement of statements) {
            const table = statement.match(/EXISTS (\w+)/)[1];
            if (existing.has(table)) {
                log(`${table}: already there.`);
                continue;
            }
            try {
                await db.query(statement);
            } catch (error) {
                // A foreign key cannot point at an older table that has no matching key.
                if (![1005, 1215, 1822].includes(error.errno)) throw error;
                await db.query(statement.replace(/,\s*FOREIGN KEY[^\n]*/g, ''));
                log(`${table}: the older tables cannot support its foreign key, so the app alone checks it.`);
            }
            log(`${table}: created.`);
        }
        await widenMeasurements(db, log);
        log('The database is ready.');
    } finally {
        await db.end();
    }
}

async function tableNames(db) {
    const [rows] = await db.query('SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()');
    return rows.map((r) => r.name.toUpperCase()); // MySQL on Windows and macOS may report lower case
}

// Older databases kept whole numbers only, which stored a BMI of 24.7 as 25.
async function widenMeasurements(db, log) {
    const [columns] = await db.query(`
        SELECT COLUMN_NAME AS name, DATA_TYPE AS type, IS_NULLABLE AS nullable
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND UPPER(TABLE_NAME) = 'VITALS_RECORDS'
        AND UPPER(COLUMN_NAME) IN ('HEIGHT', 'WEIGHT', 'BMI')`);
    for (const column of columns.filter((c) => WHOLE_NUMBER_TYPES.includes(c.type.toLowerCase()))) {
        const [[{ largest }]] = await db.query('SELECT MAX(ABS(??)) AS largest FROM VITALS_RECORDS', [column.name]);
        // Room for every whole number already stored, even a mistyped one.
        const type = Number(largest) < 10000 ? 'DECIMAL(6,2)' : 'DECIMAL(22,2)';
        await db.query(`ALTER TABLE VITALS_RECORDS MODIFY ?? ${type} ${column.nullable === 'YES' ? 'NULL' : 'NOT NULL'}`, [column.name]);
        log(`VITALS_RECORDS.${column.name}: now keeps decimals.`);
    }
}

module.exports = { setUpDatabase };

if (require.main === module) {
    const { settings } = require('./settings');
    setUpDatabase(settings).catch((error) => {
        console.error(`Database setup failed: ${error.message || error.code}`);
        process.exitCode = 1;
    });
}
