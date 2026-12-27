// this will be the backend server of the application laclinica

require('dotenv').config()

const path = require('path');
const express = require('express');
const { assertConfigured, requireStaff, login, logout } = require('./auth');

assertConfigured();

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

// to encode data from client
app.use(express.urlencoded({ extended: true }));

const { readPatientsListing, readPatientsListingForDate, createPatient, createVitalsRecord, createGenAssessentRecord, createOverweightAssessmentRecord } = require('./database');

// The pages are served from here, so they share the API's origin (no CORS needed).
// Only the files listed can be requested; backend code and .env never can.
const ROOT = path.join(__dirname, '..');
const send = (file) => (req, res) => res.sendFile(path.join(ROOT, file));

app.get('/login', send('login.html'));
app.post('/login', login);
app.post('/logout', logout);
app.get('/style.css', send('style.css'));

// Everything below needs a signed-in member of staff.
app.use(requireStaff);

app.get('/', send('index.html'));
for (const page of ['index', 'vitals_form', 'general_assessment_form', 'overweight_assessment_form', 'patients_listing']) {
    app.get(`/${page}.html`, send(`${page}.html`));
}

app.get('/api',(req,res)=>{
    res.send("Welcome to laclinica");
})

app.get('/api/patient_listing', async (req, res)=>{
    const date = req.query.date;
    try {
        const patients_listing = date ? await readPatientsListingForDate(date) : await readPatientsListing();
        res.send(patients_listing);
    } catch (error) {
        console.error(error);
        res.status(500).send({ message: "Failed to load records" });
    }
})

app.post('/api/patients_registration', async (req, res) => {
    const patient = {
        patient_number: req.body.patient_number,
        first_name: req.body.first_name,
        middle_name: req.body.middle_name,
        last_name: req.body.last_name,
        gender: req.body.gender,
        date_of_birth: req.body.date_of_birth,
        registration_date: req.body.registration_date
    }
    try {
        await createPatient(patient.patient_number, patient.first_name, patient.middle_name, patient.last_name, patient.gender, patient.date_of_birth, patient.registration_date);

        // send respose to client - for api testing
        // res.send({ "message": "Record saved successfully!", "body": patient});

        // redirect client - real app testing
        res.redirect(303, '/vitals_form.html')
    }
    catch (error) {
        console.error(error);
        res.status(500).send("Failed to save record")
    }
});

app.post('/api/vitals/', async (req, res) => {
    // get data from backend
    const vitals = {
        patient_number: req.body.patient_number,
        visit_date: req.body.visit_date,
        height: req.body.height,
        weight: req.body.weight
    }

    // calculate BMI
    const heightM = vitals.height / 100;
    const BMI = vitals.weight / (heightM * heightM)

    try {// send data to dtb
        await createVitalsRecord(vitals.patient_number, vitals.visit_date, vitals.height, vitals.weight, BMI)

        // choose redirect location based on BMI
        let redirect_location;
        if (BMI <= 25) {
            redirect_location = "/general_assessment_form.html"
        } else {
            redirect_location = "/overweight_assessment_form.html"
        }

        // completed, send message to api -- for API testing
        // res.send({ "message": "Record saved successfully!", "body": { ...vitals, "BMI": BMI }, "redirect_location": redirect_location })

        // redirect client, for custom application
        res.redirect(303, redirect_location)
    }
    catch (error) {
        console.error(error);
        res.status(500).send("Failed to save record")
    }
});

app.post('/api/general_assessment', async (req, res) => {
    // get data from client
    const records = {
        patient_number: req.body.patient_number,
        visit_date: req.body.visit_date,
        gen_health: req.body.gen_health,
        on_drugs: req.body.on_drugs,
        comments: req.body.comments
    }
    try {
        // store data in database
        await createGenAssessentRecord(records.patient_number, records.visit_date, records.gen_health, records.on_drugs, records.comments)
        // send respose to client - for api testing
        // res.send({ "message": "Record successfully saved!", "body": records })

        // redirect client - real app testing
        res.redirect(303, '/patients_listing.html')
    }
    catch (error) {
        console.error(error);
        res.status(500).send("Failed to save record")
    }
})

app.post('/api/overweight_assessment', async (req, res) => {
    // get data from client
    const records = {
        patient_number: req.body.patient_number,
        visit_date: req.body.visit_date,
        gen_health: req.body.gen_health,
        been_on_diet: req.body.been_on_diet,
        comments: req.body.comments
    }
    try {
        // store data in database
        await createOverweightAssessmentRecord(records.patient_number, records.visit_date, records.gen_health, records.been_on_diet, records.comments)
        // send respose to client - for api testing
        // res.send({ "message": "Record successfully saved!", "body": records })

        // redirect client - real app testing
        res.redirect(303, '/patients_listing.html')
    }
    catch (error) {
        console.error(error);
        res.status(500).send("Failed to save record")
    }
})

const PORT = process.env.SERVER_PORT || 3000

app.listen(PORT, ()=>{
    console.log(`Listening to port ${PORT}`)
})
