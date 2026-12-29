const { test } = require('node:test');
const assert = require('node:assert');
const rules = require('./rules');

const TODAY = '2026-06-15';
const patient = {
    patient_number: '1001', first_name: ' Amina ', middle_name: '', last_name: 'Example', gender: 'Female',
    date_of_birth: '1990-06-15', registration_date: '2026-06-15',
};
const vitals = { patient_number: '1001', visit_date: '2026-06-15', height: '172.5', weight: '70.25' };
const assessment = { patient_number: '1001', visit_date: '2026-06-15', gen_health: 'Good', on_drugs: 'No', been_on_diet: 'No', comments: 'Well' };
const errorsIn = (result) => Object.keys(result.errors);

test('BMI keeps its decimals', () => {
    assert.equal(rules.calculateBmi(170, 71.4), 24.71);
    assert.equal(rules.calculateBmi(160, 64), 25); // plain division gives 24.999999999999996
});

test('BMI labels and assessment forms follow the assignment, exactly 25 included', () => {
    assert.deepEqual([18.49, 18.5, 24.99, 25, 25.01].map(rules.bmiStatus), ['Underweight', 'Normal', 'Normal', 'Overweight', 'Overweight']);
    assert.deepEqual([24.99, 25, 25.01].map(rules.assessmentFor), ['general', 'general', 'overweight']);
});

test('age counts this year only once the birthday has come', () => {
    assert.equal(rules.ageOn('1990-06-16', TODAY), 35);
    assert.equal(rules.ageOn('1990-06-15', TODAY), 36);
    assert.equal(rules.ageOn('2000-02-29', '2026-02-28'), 25);
    assert.equal(rules.ageOn('2000-02-29', '2026-03-01'), 26);
});

test('dates must exist, and today follows the clinic timezone', () => {
    assert.ok(rules.isDate('2024-02-29'));
    for (const bad of ['2026-02-29', '2026-13-01', '15/06/2026', '', null, ['2026-06-15']]) assert.equal(rules.isDate(bad), false);
    const lateEvening = new Date('2026-06-14T22:30:00Z');
    assert.equal(rules.todayIn('Africa/Nairobi', lateEvening), '2026-06-15');
    assert.equal(rules.todayIn('UTC', lateEvening), '2026-06-14');
});

test('a patient is tidied and accepted', () => {
    const { values, errors } = rules.validatePatient(patient, TODAY);
    assert.deepEqual(errors, {});
    assert.equal(values.first_name, 'Amina');
    assert.equal(values.middle_name, null);
    assert.equal(values.patient_number, 1001);
});

test('each patient mistake is named', () => {
    assert.deepEqual(errorsIn(rules.validatePatient({}, TODAY)),
        ['first_name', 'last_name', 'gender', 'date_of_birth', 'patient_number', 'registration_date']);
    const cases = {
        first_name: 'x'.repeat(51), gender: 'Other', date_of_birth: '2026-06-16', patient_number: '-4', registration_date: '1980-01-01',
    };
    for (const [field, value] of Object.entries(cases)) {
        assert.deepEqual(errorsIn(rules.validatePatient({ ...patient, [field]: value }, TODAY)), [field]);
    }
    for (const number of ['0', '1.5', 'null', '2147483648']) assert.equal(rules.parsePatientNumber(number), null);
});

test('vitals must be sensible numbers', () => {
    assert.deepEqual(rules.validateVitals(vitals, TODAY).errors, {});
    assert.deepEqual(rules.validateVitals({ ...vitals, height: 172.5, weight: 70 }, TODAY).errors, {});
    for (const height of ['0', '29', '251', '172.55', 'tall', '-170', '1e2', '']) {
        assert.deepEqual(errorsIn(rules.validateVitals({ ...vitals, height }, TODAY)), ['height'], height);
    }
    for (const weight of ['0', '501', '70.255', 'NaN', null, {}]) {
        assert.deepEqual(errorsIn(rules.validateVitals({ ...vitals, weight }, TODAY)), ['weight'], String(weight));
    }
    assert.deepEqual(errorsIn(rules.validateVitals({ ...vitals, visit_date: '2026-06-16' }, TODAY)), ['visit_date']);
});

test('assessments need every choice; comments are optional on the overweight form only', () => {
    assert.deepEqual(rules.validateAssessment('general', assessment, TODAY).errors, {});
    assert.deepEqual(errorsIn(rules.validateAssessment('general', { ...assessment, gen_health: '', on_drugs: 'Maybe', comments: ' ' }, TODAY)),
        ['gen_health', 'on_drugs', 'comments']);
    assert.deepEqual(errorsIn(rules.validateAssessment('overweight', { ...assessment, been_on_diet: undefined, comments: '' }, TODAY)), ['been_on_diet']);
});

test('the list shows everyone, their latest visit and what is missing', () => {
    const person = (PATIENT_NUMBER) => ({ PATIENT_NUMBER, FIRST_NAME: 'Test', MIDDLE_NAME: null, LAST_NAME: `P${PATIENT_NUMBER}`, DATE_OF_BIRTH: '1990-01-01' });
    const visit = (PATIENT_NUMBER, VISIT_DATE, WEIGHT) => ({ PATIENT_NUMBER, VISIT_DATE, HEIGHT: '170.00', WEIGHT, BMI: '25.00' });
    const visits = [visit(1, '2026-01-10', '80.00'), visit(1, '2026-03-01', '71.00')];
    const patients = [person(1), person(2)];

    const all = rules.buildListing(patients, visits, new Set(['1 2026-03-01']), TODAY);
    assert.equal(all.length, 2);
    assert.equal(all[0].visit_date, '2026-03-01');
    assert.equal(all[0].bmi, 24.57); // from height and weight, not the rounded 25 an older database kept
    assert.equal(all[0].bmi_status, 'Normal');
    assert.deepEqual(all[0].missing_assessments, [{ visit_date: '2026-01-10', page: '/overweight_assessment_form.html?patient=1&visit=2026-01-10' }]);
    assert.equal(all[1].visit_date, null);

    const past = rules.buildListing(patients, visits, new Set(), TODAY, '2026-01-10');
    assert.deepEqual(past.map((r) => [r.patient_number, r.visit_date, r.bmi_status]), [[1, '2026-01-10', 'Overweight']]);
});
