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
CLIENT_PORT=5500
```

## Install and Run

1. Open a terminal in the project root.
2. Install backend dependencies:

```bash
cd backend
npm install
```

3. Start the backend server:

```bash
node index.js
```

4. Serve the frontend from the project root. For example:

```bash
python -m http.server 5500
```

Then open:

```text
http://127.0.0.1:5500/
```

## API Endpoints

The backend exposes these routes:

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

- The frontend form actions point to `http://127.0.0.1:3000`, so the backend must be running before submitting forms.
- This is a local clinic app and does not include full authentication, user roles, or deployment configuration.
