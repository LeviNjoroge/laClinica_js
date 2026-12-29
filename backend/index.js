// The laClinica server: the pages, the staff sign-in and the API.

require('./settings'); // loads .env before auth.js reads it

const path = require('path');
const express = require('express');
const { assertConfigured, requireStaff, login, logout } = require('./auth');
const database = require('./database');
const { messagePage } = require('./message-page');
const {
    ASSESSMENTS, Problem, isDate, todayIn, ageOn, calculateBmi, assessmentFor, vitalsPage, assessmentPage,
    parsePatientNumber, validatePatient, validateVitals, validateAssessment, fullName, buildListing,
} = require('./rules');

assertConfigured();

// "Today" on the clinic's calendar, which may differ from the server's
const today = () => todayIn(process.env.CLINIC_TIMEZONE || undefined);
today(); // fails now, not on the first form, if CLINIC_TIMEZONE is misspelt

const app = express();
app.disable('x-powered-by');
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);

app.use((req, res, next) => {
    res.set({
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex',
        'Cache-Control': 'no-store',
    });
    next();
});

app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// The pages are served from here, so they share the API's origin (no CORS needed).
// Only the files listed can be requested; backend code and .env never can.
const ROOT = path.join(__dirname, '..');
const send = (file) => (req, res) => res.sendFile(file, { root: ROOT });

app.get('/login', send('login.html'));
app.post('/login', login);
app.post('/logout', logout);
app.get('/style.css', send('style.css'));

// Everything below needs a signed-in member of staff.
app.use(requireStaff);

app.get('/', send('index.html'));
app.get('/app.js', send('app.js'));
for (const page of ['index', 'vitals_form', 'general_assessment_form', 'overweight_assessment_form', 'patients_listing']) {
    app.get(`/${page}.html`, send(`${page}.html`));
}

// The pages send JSON and read `next`; an ordinary form post is redirected there instead.
function saved(req, res, message, next) {
    if (req.is('json')) return res.status(201).json({ message, next });
    res.redirect(303, next);
}

function accept({ values, errors }) {
    if (Object.keys(errors).length) throw new Problem(400, 'Nothing was saved yet. Please correct the answers marked below.', errors);
    return values;
}

app.get('/api', (req, res) => {
    res.send('Welcome to laclinica');
});

app.get('/api/patient_listing', async (req, res) => {
    const { date } = req.query;
    if (date && !isDate(date)) throw new Problem(400, 'Choose a real date to filter by.');
    const [patients, visits, assessed] = await Promise.all([database.readPatients(), database.readVisits(date), database.readAssessed()]);
    res.json(buildListing(patients, visits, assessed, today(), date));
});

// Who a form is for and, with ?visit=YYYY-MM-DD, the visit it belongs to
app.get('/api/patients/:number', async (req, res) => {
    const { visit } = req.query;
    if (visit && !isDate(visit)) throw new Problem(400, 'The visit date in the address is not a real date.');
    // a number that cannot exist is an unknown patient too
    const patient = await database.findPatient(parsePatientNumber(req.params.number) ?? 0);
    const number = patient.PATIENT_NUMBER;
    const body = { patient_number: number, name: fullName(patient), age: ageOn(patient.DATE_OF_BIRTH, today()) };
    if (visit) {
        body.visit = await database.findVisit(number, visit);
        body.visit.page = assessmentPage(body.visit.assessment, number, visit);
    }
    res.json(body);
});

app.post('/api/patients_registration', async (req, res) => {
    const patient = accept(validatePatient(req.body ?? {}, today()));
    await database.createPatient(patient);
    saved(req, res, 'Patient registered.', vitalsPage(patient.patient_number));
});

app.post('/api/vitals', async (req, res) => {
    const vitals = accept(validateVitals(req.body ?? {}, today()));
    const bmi = calculateBmi(vitals.height, vitals.weight);
    await database.createVisit(vitals, bmi);
    saved(req, res, 'Vitals saved.', assessmentPage(assessmentFor(bmi), vitals.patient_number, vitals.visit_date));
});

for (const kind of Object.keys(ASSESSMENTS)) {
    app.post(`/api/${kind}_assessment`, async (req, res) => {
        const assessment = accept(validateAssessment(kind, req.body ?? {}, today()));
        await database.createAssessment(kind, assessment);
        saved(req, res, 'Assessment saved.', `/patients_listing.html?saved=${assessment.patient_number}`);
    });
}

app.use('/api', (req, res) => {
    res.status(404).json({ message: 'There is nothing at this address.' });
});

// Express recognises error handlers by their four parameters
app.use((error, req, res, next) => {
    let problem = error;
    if (!(error instanceof Problem)) {
        if (error.status >= 400 && error.status < 500) {
            problem = new Problem(error.status, 'The server could not read what was sent.');
        } else {
            // the code and message only: the full error would copy patient details into the log
            console.error(`${req.method} ${req.path} failed:`, error.code ?? error.name, error.sqlMessage ? '' : error.message);
            problem = new Problem(500, 'Something went wrong on the server and nothing was saved. Try again, and tell the administrator if it continues.');
        }
    }
    res.status(problem.status);
    if (req.method === 'POST' && !req.is('json')) {
        const details = Object.values(problem.errors).filter((m) => m !== problem.message);
        return res.send(messagePage('Not saved', [problem.message, ...details, 'Use your browser\'s Back button to return to the form.']));
    }
    res.json({ message: problem.message, errors: problem.errors });
});

const PORT = process.env.SERVER_PORT || 3000;

database.checkReady().then(() => {
    app.listen(PORT, (error) => {
        if (error) {
            console.error(error.code === 'EADDRINUSE'
                ? `Could not start: port ${PORT} is already in use. Stop the other program or change SERVER_PORT in .env.`
                : `Could not start: ${error.message}`);
            process.exit(1);
        }
        console.log(`laClinica is running at http://localhost:${PORT}/`);
    });
}).catch((error) => {
    const hint = error.code === 'ER_BAD_DB_ERROR' ? '. Run: npm run setup-db' : '';
    console.error(`Could not start: ${error.message || error.code}${hint}`);
    process.exit(1);
});
