// All reading from and writing to MySQL.

const mysql = require('mysql2/promise');
const { settings } = require('./settings');
const { ASSESSMENTS, Problem, assessmentFor, describeVisit } = require('./rules');

// dateStrings keeps DATE columns as YYYY-MM-DD text instead of moving them between timezones
const pool = mysql.createPool({ ...settings, dateStrings: true });

const TABLES = { general: 'ASSESSMENT_RECORDS', overweight: 'OVERWEIGHT_ASSESSMENT_RECORDS' };

// Stops the server starting on a database that would lose data or fail on the first form.
async function checkReady() {
    const [columns] = await pool.query(`
        SELECT UPPER(TABLE_NAME) AS tableName, UPPER(COLUMN_NAME) AS name, DATA_TYPE AS type
        FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`);
    const tables = new Set(columns.map((c) => c.tableName));
    const missing = ['PATIENTS_REGISTRATION', 'VITALS_RECORDS', ...Object.values(TABLES)].some((t) => !tables.has(t));
    const wholeNumbers = columns.some((c) => c.tableName === 'VITALS_RECORDS'
        && ['HEIGHT', 'WEIGHT', 'BMI'].includes(c.name) && /int$/i.test(c.type));
    if (missing || wholeNumbers) throw new Error('The database tables are missing or out of date. Run: npm run setup-db');
}

async function readPatients() {
    const [rows] = await pool.query(`
        SELECT PATIENT_NUMBER, FIRST_NAME, MIDDLE_NAME, LAST_NAME, DATE_OF_BIRTH
        FROM PATIENTS_REGISTRATION ORDER BY LAST_NAME, FIRST_NAME, PATIENT_NUMBER`);
    return rows;
}

async function readVisits(date) {
    const [rows] = await pool.query(`
        SELECT PATIENT_NUMBER, VISIT_DATE, HEIGHT, WEIGHT, BMI FROM VITALS_RECORDS
        ${date ? 'WHERE VISIT_DATE = ?' : ''} ORDER BY VISIT_DATE DESC, BMI DESC`, date ? [date] : []);
    return rows;
}

// The visits that have an assessment, as "number date"
async function readAssessed() {
    const [rows] = await pool.query(`
        SELECT PATIENT_NUMBER, VISIT_DATE FROM ASSESSMENT_RECORDS
        UNION SELECT PATIENT_NUMBER, VISIT_DATE FROM OVERWEIGHT_ASSESSMENT_RECORDS`);
    return new Set(rows.map((r) => `${r.PATIENT_NUMBER} ${r.VISIT_DATE}`));
}

async function findPatient(patientNumber, db = pool, lock = '') {
    const [rows] = await db.query(`SELECT * FROM PATIENTS_REGISTRATION WHERE PATIENT_NUMBER = ? ${lock}`, [patientNumber]);
    if (!rows.length) {
        const message = 'No patient is registered with that number.';
        throw new Problem(404, message, { patient_number: message });
    }
    return rows[0];
}

async function findVisit(patientNumber, visitDate, db = pool) {
    const [rows] = await db.query(`
        SELECT VISIT_DATE, HEIGHT, WEIGHT, BMI FROM VITALS_RECORDS
        WHERE PATIENT_NUMBER = ? AND VISIT_DATE = ? ORDER BY BMI DESC LIMIT 1`, [patientNumber, visitDate]);
    if (!rows.length) throw new Problem(404, 'No vitals are recorded for this patient on that date. Record the vitals first.');
    const [done] = await db.query(`
        SELECT 1 FROM ASSESSMENT_RECORDS WHERE PATIENT_NUMBER = ? AND VISIT_DATE = ?
        UNION SELECT 1 FROM OVERWEIGHT_ASSESSMENT_RECORDS WHERE PATIENT_NUMBER = ? AND VISIT_DATE = ?`,
    [patientNumber, visitDate, patientNumber, visitDate]);
    return { ...describeVisit(rows[0]), assessed: done.length > 0 };
}

// Older databases have no unique or foreign keys. Locking the patient's row while checking and saving
// means two people cannot both pass the check and save the same visit twice.
async function withPatient(patientNumber, work) {
    const db = await pool.getConnection();
    try {
        await db.beginTransaction();
        await work(db, await findPatient(patientNumber, db, 'FOR UPDATE'));
        await db.commit();
    } catch (error) {
        await db.rollback();
        throw error;
    } finally {
        db.release();
    }
}

async function createPatient(p) {
    try {
        await pool.query(`
            INSERT INTO PATIENTS_REGISTRATION
            (PATIENT_NUMBER, FIRST_NAME, MIDDLE_NAME, LAST_NAME, GENDER, DATE_OF_BIRTH, REGISTRATION_DATE)
            VALUES (?,?,?,?,?,?,?)`,
        [p.patient_number, p.first_name, p.middle_name, p.last_name, p.gender, p.date_of_birth, p.registration_date]);
    } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
        const message = 'That patient number is already in use. Check the number, or find the patient in the list.';
        throw new Problem(409, message, { patient_number: message });
    }
}

async function createVisit(v, bmi) {
    await withPatient(v.patient_number, async (db, patient) => {
        if (v.visit_date < patient.DATE_OF_BIRTH) {
            const message = "The visit date cannot be before the patient's date of birth.";
            throw new Problem(400, message, { visit_date: message });
        }
        const [same] = await db.query('SELECT 1 FROM VITALS_RECORDS WHERE PATIENT_NUMBER = ? AND VISIT_DATE = ? LIMIT 1', [v.patient_number, v.visit_date]);
        if (same.length) {
            const message = 'This patient already has vitals for that date. Choose another visit date.';
            throw new Problem(409, message, { visit_date: message });
        }
        await db.query('INSERT INTO VITALS_RECORDS (PATIENT_NUMBER, VISIT_DATE, HEIGHT, WEIGHT, BMI) VALUES (?,?,?,?,?)',
            [v.patient_number, v.visit_date, v.height, v.weight, bmi]);
    });
}

async function createAssessment(kind, a) {
    const { question } = ASSESSMENTS[kind];
    await withPatient(a.patient_number, async (db) => {
        const visit = await findVisit(a.patient_number, a.visit_date, db);
        if (visit.assessed) throw new Problem(409, 'This visit already has an assessment, so nothing was saved.');
        const needed = assessmentFor(visit.bmi);
        if (needed !== kind) throw new Problem(400, `The BMI at this visit was ${visit.bmi}, so it needs the ${needed} assessment form.`);
        await db.query(`INSERT INTO ?? (PATIENT_NUMBER, VISIT_DATE, GEN_HEALTH, ??, COMMENTS) VALUES (?,?,?,?,?)`,
            [TABLES[kind], question.toUpperCase(), a.patient_number, a.visit_date, a.gen_health, a[question], a.comments]);
    });
}

const close = () => pool.end();

module.exports = {
    checkReady, readPatients, readVisits, readAssessed, findPatient, findVisit,
    createPatient, createVisit, createAssessment, close,
};
