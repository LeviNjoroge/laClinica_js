// The clinic's rules as pure functions: no database, no server, no clock of their own.
// Every value a page sends is checked here, so the pages do not repeat the rules.

const MAX_PATIENT_NUMBER = 2147483647; // the largest value the INT column holds
const LIMITS = {
    height: { min: 30, max: 250, decimals: 1, unit: 'cm', label: 'Height', example: '172.5' },
    weight: { min: 0.5, max: 500, decimals: 2, unit: 'kg', label: 'Weight', example: '70.5' },
};
const MAX_COMMENTS = 2000;

// The two assessment forms. `question` is the one that differs between them.
const ASSESSMENTS = {
    general: {
        page: '/general_assessment_form.html',
        question: 'on_drugs',
        questionError: 'Say whether the patient is currently using any drugs.',
        commentsRequired: true,
    },
    overweight: {
        page: '/overweight_assessment_form.html',
        question: 'been_on_diet',
        questionError: 'Say whether the patient has ever been on a diet to lose weight.',
        commentsRequired: false,
    },
};

// An expected refusal, with the HTTP status and the wording staff will read.
class Problem extends Error {
    constructor(status, message, errors = {}) {
        super(message);
        this.status = status;
        this.errors = errors;
    }
}

// Dates stay as YYYY-MM-DD text throughout, so no timezone can move them by a day.
function isDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function todayIn(timeZone, now = new Date()) {
    const parts = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
    const part = (type) => parts.find((p) => p.type === type).value;
    return `${part('year')}-${part('month')}-${part('day')}`;
}

function ageOn(dateOfBirth, today) {
    const years = Number(today.slice(0, 4)) - Number(dateOfBirth.slice(0, 4));
    return today.slice(5) < dateOfBirth.slice(5) ? years - 1 : years;
}

// Rounded to two decimals once, so the number staff see is the number the rules use.
function calculateBmi(heightCm, weightKg) {
    return Math.round((weightKg * 1000000) / (heightCm * heightCm)) / 100;
}

function bmiStatus(bmi) {
    if (bmi < 18.5) return 'Underweight';
    if (bmi < 25) return 'Normal';
    return 'Overweight';
}

function assessmentFor(bmi) {
    return bmi <= 25 ? 'general' : 'overweight';
}

const vitalsPage = (patientNumber) => `/vitals_form.html?patient=${patientNumber}`;
const assessmentPage = (kind, patientNumber, visitDate) => `${ASSESSMENTS[kind].page}?patient=${patientNumber}&visit=${visitDate}`;

const text = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '');

function parsePatientNumber(value) {
    const number = /^\d{1,10}$/.test(text(value)) ? Number(text(value)) : 0;
    return number >= 1 && number <= MAX_PATIENT_NUMBER ? number : null;
}

function checkPatientNumber(body, values, errors) {
    values.patient_number = parsePatientNumber(body.patient_number);
    if (values.patient_number === null) {
        errors.patient_number = text(body.patient_number).length > 9
            ? 'That patient number is too long.'
            : 'Enter the patient number, using digits only.';
    }
}

function checkDate(body, field, label, today, values, errors) {
    values[field] = text(body[field]);
    if (!values[field]) errors[field] = `Enter the ${label}.`;
    else if (!isDate(values[field])) errors[field] = `Enter the ${label} as a real date.`;
    else if (values[field] > today) errors[field] = `The ${label} cannot be in the future.`;
}

function checkChoice(body, field, choices, message, values, errors) {
    values[field] = text(body[field]);
    if (!choices.includes(values[field])) errors[field] = message;
}

function validatePatient(body, today) {
    const values = {};
    const errors = {};
    for (const [field, label] of [['first_name', 'first name'], ['middle_name', 'middle name'], ['last_name', 'last name']]) {
        values[field] = text(body[field]).replace(/\s+/g, ' ');
        if (!values[field] && field !== 'middle_name') errors[field] = `Enter the ${label}.`;
        if ([...values[field]].length > 50) errors[field] = `Shorten the ${label} to 50 characters or fewer.`;
    }
    values.middle_name ||= null;
    checkChoice(body, 'gender', ['Male', 'Female'], 'Choose male or female.', values, errors);
    checkDate(body, 'date_of_birth', 'date of birth', today, values, errors);
    if (!errors.date_of_birth && ageOn(values.date_of_birth, today) > 130) {
        errors.date_of_birth = 'Check the year: this date of birth is more than 130 years ago.';
    }
    checkPatientNumber(body, values, errors);
    checkDate(body, 'registration_date', 'registration date', today, values, errors);
    if (!errors.date_of_birth && !errors.registration_date && values.registration_date < values.date_of_birth) {
        errors.registration_date = 'The registration date cannot be before the date of birth.';
    }
    return { values, errors };
}

function checkMeasurement(body, field, values, errors) {
    const { min, max, decimals, unit, label, example } = LIMITS[field];
    const given = text(body[field]);
    values[field] = Number(given);
    if (!given) errors[field] = `Enter the ${field} in ${unit}.`;
    else if (!/^\d+(\.\d+)?$/.test(given)) errors[field] = `Enter the ${field} as a number, such as ${example}.`;
    else if (values[field] < min || values[field] > max) errors[field] = `${label} must be between ${min} and ${max} ${unit}.`;
    else if ((given.split('.')[1] ?? '').replace(/0+$/, '').length > decimals) {
        errors[field] = `Give the ${field} to ${decimals} decimal ${decimals === 1 ? 'place' : 'places'} at most.`;
    }
}

function validateVitals(body, today) {
    const values = {};
    const errors = {};
    checkPatientNumber(body, values, errors);
    checkDate(body, 'visit_date', 'visit date', today, values, errors);
    checkMeasurement(body, 'height', values, errors);
    checkMeasurement(body, 'weight', values, errors);
    return { values, errors };
}

function validateAssessment(kind, body, today) {
    const { question, questionError, commentsRequired } = ASSESSMENTS[kind];
    const values = {};
    const errors = {};
    checkPatientNumber(body, values, errors);
    checkDate(body, 'visit_date', 'visit date', today, values, errors);
    checkChoice(body, 'gen_health', ['Good', 'Poor'], 'Choose good or poor general health.', values, errors);
    checkChoice(body, question, ['Yes', 'No'], questionError, values, errors);
    values.comments = text(body.comments);
    if (commentsRequired && !values.comments) errors.comments = 'Enter your comments.';
    if ([...values.comments].length > MAX_COMMENTS) errors.comments = `Shorten the comments to ${MAX_COMMENTS} characters or fewer.`;
    return { values, errors };
}

const fullName = (p) => [p.FIRST_NAME, p.MIDDLE_NAME, p.LAST_NAME].filter(Boolean).join(' ');

// A visit row from the database, with its BMI worked out from the stored height and weight.
// Older databases rounded BMI to a whole number, so the stored BMI is only a fallback.
function describeVisit(row) {
    const height = Number(row.HEIGHT);
    const weight = Number(row.WEIGHT);
    const bmi = height > 0 && weight > 0 ? calculateBmi(height, weight) : Number(row.BMI);
    return { visit_date: row.VISIT_DATE, height, weight, bmi, status: bmiStatus(bmi), assessment: assessmentFor(bmi) };
}

// One row per patient with their latest visit or, when a date is given, one row per visit made that day.
// `assessed` holds "number date" for every visit that has an assessment.
function buildListing(patients, visitRows, assessed, today, date) {
    const visitsOf = new Map();
    for (const row of visitRows) {
        if (!visitsOf.has(row.PATIENT_NUMBER)) visitsOf.set(row.PATIENT_NUMBER, []);
        visitsOf.get(row.PATIENT_NUMBER).push(describeVisit(row));
    }
    return patients.flatMap((patient) => {
        const number = patient.PATIENT_NUMBER;
        const visits = (visitsOf.get(number) ?? []).sort((a, b) => b.visit_date.localeCompare(a.visit_date));
        const unfinished = (list) => {
            const links = new Map();
            for (const v of list) {
                if (!assessed.has(`${number} ${v.visit_date}`) && !links.has(v.visit_date)) {
                    links.set(v.visit_date, { visit_date: v.visit_date, page: assessmentPage(v.assessment, number, v.visit_date) });
                }
            }
            return [...links.values()];
        };
        const row = (visit, pending) => ({
            patient_number: number,
            name: fullName(patient),
            age: ageOn(patient.DATE_OF_BIRTH, today),
            bmi: visit?.bmi ?? null,
            bmi_status: visit?.status ?? null,
            visit_date: visit?.visit_date ?? null,
            vitals_page: vitalsPage(number),
            missing_assessments: pending,
        });
        if (date) return visits.filter((v) => v.visit_date === date).map((v) => row(v, unfinished([v])));
        return [row(visits[0], unfinished(visits))];
    });
}

module.exports = {
    ASSESSMENTS, Problem,
    isDate, todayIn, ageOn, calculateBmi, bmiStatus, assessmentFor,
    vitalsPage, assessmentPage, parsePatientNumber,
    validatePatient, validateVitals, validateAssessment,
    fullName, describeVisit, buildListing,
};
