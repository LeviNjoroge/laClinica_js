# laClinica — Patient Intake & Assessment System

A full-stack patient intake application built with vanilla JavaScript, Node.js, Express, and MySQL.

laClinica manages the patient intake workflow from registration through vital-sign recording and health assessment. The application exposes a REST-style API for patient and assessment data, persists records in MySQL, calculates BMI from submitted vitals, and uses the result to determine the appropriate assessment workflow.

## What it demonstrates

- Designing and consuming HTTP API endpoints
- Building a Node.js/Express backend
- Persisting application data in MySQL
- Separating database operations from application logic
- Implementing server-side business rules
- Connecting a JavaScript frontend to a backend API
- Handling multi-step application workflows

## Tech Stack

- Frontend: HTML, CSS, JavaScript
- Backend: Node.js + Express
- Database: MySQL
- Driver: mysql2

## Project Structure

- `index.html` — patient registration form
- `vitals_form.html` — vitals entry form
- `general_assessment_form.html` — general assessment form
- `overweight_assessment_form.html` — overweight assessment form
- `patients_listing.html` — listing of patients and visit summaries
- `script.js` — frontend logic
- `style.css` — app styling
- `backend/` — server and database logic
  - `index.js` — Express API server
  - `database.js` — MySQL queries
  - `auth.js` — staff sign-in and session checks
  - `package.json` — backend dependencies and scripts

## Database Setup

Create a MySQL database and make sure the following tables exist:

- `PATIENTS_REGISTRATION`
- `VITALS_RECORDS`
- `ASSESSMENT_RECORDS`
- `OVERWEIGHT_ASSESSMENT_RECORDS`

The app expects a `.env` file in the `backend` folder with values similar to:

```env
MYSQL_HOST=localhost
MYSQL_USER=root
MYSQL_PASSWORD=your_password
MYSQL_DATABASE=laClinica
SERVER_PORT=3000
STAFF_USERNAME=your_staff_username
STAFF_PASSWORD_HASH=output_of_hash-password.js
SESSION_SECRET=at_least_32_random_characters
```

## Staff sign-in

Every page and API route that touches patient data needs a signed-in member of staff. The check runs on the server (`backend/auth.js`), and the server refuses to start until the three sign-in values are set.

- `STAFF_PASSWORD_HASH`: run `node hash-password.js` in `backend/` and paste the line it prints. Only the hash is stored.
- `SESSION_SECRET`: for example the output of `openssl rand -hex 32`.
- Set `NODE_ENV=production` when serving over HTTPS, so the session cookie is only sent on secure connections.

## Install and Run

```bash
cd backend
npm install
npm start
```

Then open `http://localhost:3000/` and sign in. The server serves the pages and the API together, so there is no separate frontend server.

Run the tests with `npm test`. They use a stubbed database, so MySQL is not needed.

## Public site

`site/` is the only folder published at https://laclinica.lensor.tech (see `wrangler.jsonc`). It describes the project and collects no data. The forms and the backend are not deployed there.

## API Endpoints

The backend exposes these routes:

- `POST /login`, `POST /logout` — staff session
- `GET /api` — welcome endpoint
- `GET /api/patient_listing` — fetch patient list
- `POST /api/patients_registration` — register a patient
- `POST /api/vitals` — store vitals and calculate BMI
- `POST /api/general_assessment` — save general assessment
- `POST /api/overweight_assessment` — save overweight assessment

## Workflow

1. Register a patient from the main form.
2. Enter vitals for the patient.
3. The system computes BMI.
4. If BMI is `<= 25`, the user is sent to the general assessment form.
5. If BMI is `> 25`, the user is sent to the overweight assessment form.
6. The final record is stored in the database and the patient list can be reviewed.

## Notes

- This is a learning project with a single staff account. It has no user roles or audit log, so it should not hold real patient records as it stands.
