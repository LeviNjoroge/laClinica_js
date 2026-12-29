// Checks the queries against a real MySQL server. Skipped unless TEST_MYSQL_DATABASE is set, because it
// drops and recreates that database. The name must end in _test, so it cannot be the clinic's own.
const { test, after } = require('node:test');
const assert = require('node:assert');
const mysql = require('mysql2/promise');
const { settings } = require('./settings');

const name = process.env.TEST_MYSQL_DATABASE;
settings.database = name;
const { setUpDatabase } = require('./setup-db');
const database = require('./database');
const { buildListing } = require('./rules');

const OLD_TABLES = `
    CREATE TABLE PATIENTS_REGISTRATION (PATIENT_NUMBER INT PRIMARY KEY, FIRST_NAME VARCHAR(50) NOT NULL, MIDDLE_NAME VARCHAR(50) NULL,
        LAST_NAME VARCHAR(50) NOT NULL, GENDER ENUM('Male','Female') NOT NULL, DATE_OF_BIRTH DATE NOT NULL, REGISTRATION_DATE DATE NOT NULL);
    CREATE TABLE VITALS_RECORDS (PATIENT_NUMBER INT NOT NULL, VISIT_DATE DATE NOT NULL, HEIGHT INT NOT NULL, WEIGHT INT NOT NULL, BMI INT NOT NULL);
    INSERT INTO PATIENTS_REGISTRATION VALUES (7, 'Old', NULL, 'Record', 'Male', '1980-05-05', '2025-01-01');
    INSERT INTO VITALS_RECORDS VALUES (7, '2025-01-01', 180, 80, 25)`;

const patient = (patient_number) => ({
    patient_number, first_name: 'Test', middle_name: null, last_name: 'Patient', gender: 'Female', date_of_birth: '1990-06-15', registration_date: '2026-01-05',
});
const visit = { patient_number: 1, visit_date: '2026-01-05', height: 170.5, weight: 71.8 };
const answers = { patient_number: 1, visit_date: '2026-01-05', gen_health: 'Good', on_drugs: 'No', been_on_diet: 'No', comments: 'Well' };
const refused = (status) => (error) => error.status === status;

async function start(sql) {
    assert.match(name, /_test$/, 'TEST_MYSQL_DATABASE must end in _test');
    const db = await mysql.createConnection({ ...settings, database: undefined, multipleStatements: true });
    await db.query('DROP DATABASE IF EXISTS ??; CREATE DATABASE ??', [name, name]);
    if (sql) {
        await db.query('USE ??', [name]);
        await db.query(sql);
    }
    await db.end();
}
const setUp = () => setUpDatabase(settings, () => {});

async function checkSaving() {
    await database.checkReady();
    await database.createPatient(patient(1));
    await assert.rejects(database.createPatient(patient(1)), refused(409));
    await assert.rejects(database.createVisit({ ...visit, patient_number: 99 }, 24.7), refused(404));
    // the same visit twice at the same moment: only one may be saved
    const both = await Promise.allSettled([database.createVisit(visit, 24.7), database.createVisit(visit, 24.7)]);
    assert.deepEqual(both.map((r) => r.reason?.status ?? 'saved').sort(), [409, 'saved']);
    const stored = await database.findVisit(1, '2026-01-05');
    assert.deepEqual([stored.visit_date, stored.height, stored.weight, stored.bmi], ['2026-01-05', 170.5, 71.8, 24.7]);
    await assert.rejects(database.createAssessment('general', { ...answers, visit_date: '2026-01-06' }), refused(404));
    await assert.rejects(database.createAssessment('overweight', answers), refused(400));
    await database.createAssessment('general', answers);
    await assert.rejects(database.createAssessment('general', answers), refused(409));
}

const options = { skip: !name && 'set TEST_MYSQL_DATABASE to run it' };

test('a new database is set up twice without harm and saves visits', options, async () => {
    await start();
    await setUp();
    await setUp();
    await checkSaving();
});

test('an older database keeps its rows, gains decimals and gets the same checks', options, async () => {
    await start(OLD_TABLES);
    await assert.rejects(database.checkReady(), /setup-db/);
    await setUp();
    await setUp();
    await checkSaving();
    const listing = buildListing(await database.readPatients(), await database.readVisits(), await database.readAssessed(), '2026-06-15');
    const old = listing.find((r) => r.patient_number === 7);
    assert.deepEqual([old.visit_date, old.bmi, old.bmi_status], ['2025-01-01', 24.69, 'Normal']);
});

after(() => database.close());
