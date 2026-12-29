# laClinica: a patient management system in development

laClinica is a patient management system made to help hospitals become digital and work more efficiently. It is still in development, and this repository holds the parts built so far.

**Do not put real patient records in it yet.** It isn't finished: everyone shares one staff account and nothing records who did what. Use invented patients only.

It is built with plain HTML, CSS and JavaScript, Node.js, Express and MySQL.

## What works today

- **Staff sign-in.** Patient pages and data open only to a signed-in member of staff.
- **Registration.** Staff record a patient's name, gender, date of birth, patient number and registration date.
- **Vitals.** Staff enter height and weight for a visit, and the server works out the BMI.
- **Assessment.** The BMI decides whether the visit gets the general or the overweight assessment form.
- **More visits.** A patient can come back any number of times, with one visit per day.
- **Patient list.** It shows each patient's latest visit and links to any vitals or assessment still missing.
- **Visits by date.** Staff can pick a date and see the visits made that day.

## Not built yet

- Separate staff accounts and roles
- An audit log of who viewed or changed a record
- Editing or deleting a saved record
- Search by name or patient number
- A page with one patient's full history, including the answers saved in past assessments
- Billing

## Set up and run

You need Node.js 22 or later and a running MySQL server (MariaDB works too).

1. Install the packages.

   ```bash
   cd backend
   npm ci
   ```

2. Create the settings file.

   ```bash
   cp .env.example .env
   ```

   Open `.env` and fill in the MySQL values. The MySQL user must be allowed to create the database named in `MYSQL_DATABASE`, or the database must already exist and the user must be allowed to create and alter its tables.

3. Fill in the staff sign-in values in `.env`.

   - `STAFF_USERNAME`: any name you like.
   - `STAFF_PASSWORD_HASH`: run `node hash-password.js`, type a password of 12 characters or more, and copy the line it prints over the one in `.env`. Only the hash is stored.
   - `SESSION_SECRET`: at least 32 random characters, for example the output of `openssl rand -hex 32`.

4. Create the tables.

   ```bash
   npm run setup-db
   ```

5. Start the server.

   ```bash
   npm start
   ```

Open `http://localhost:3000/` and sign in. The server provides both the pages and the API.

`CLINIC_TIMEZONE` decides what "today" is for ages and for refusing future dates. If it is empty, the server's own timezone is used. Set `NODE_ENV=production` when serving over HTTPS, so the session cookie is only sent on secure connections.

## Updating an older database

Earlier versions had no setup step and stored height, weight and BMI as whole numbers, so a BMI of 24.7 became 25. Back up the database, then run `npm run setup-db`. It creates any missing tables and changes those three columns to decimals. It never drops a table or deletes a row, and it is safe to run again. The server will not start until this has been done.

Tables that already exist do not gain unique or foreign keys, because old rows might break them. The app makes the same checks itself before saving.

BMI is shown from the stored height and weight, so older visits are labelled correctly even though their stored BMI was rounded.

## How it works

1. Register a patient on the first page.
2. Record vitals for a visit. A patient can have one visit per day.
3. The server works out the BMI, rounded to two decimals.
4. A BMI of 25 or less leads to the general assessment form. A BMI above 25 leads to the overweight assessment form.
5. The visit appears in the patient list. If the vitals or an assessment were skipped, the list links to the missing form.

The list labels a BMI below 18.5 as Underweight, below 25 as Normal, and anything else as Overweight.

**Exactly 25.** The assignment's two rules overlap here: a BMI of exactly 25.00 is labelled Overweight in the list but goes to the general assessment form. The app follows both rules as they were given.

Filtering the list by date shows the visits made on that date, including earlier visits of patients who have come back since.

Comments are required on the general form and optional on the overweight form. Height is accepted from 30 to 250 cm and weight from 0.5 to 500 kg.

## Staff sign-in

Every page and API route that touches patient data needs a signed-in member of staff. The check runs on the server (`backend/auth.js`), and the server refuses to start until the three sign-in values are set. A session lasts 8 hours. After 5 failed attempts, sign-in is blocked for 15 minutes.

If a session ends while a form is open, the form keeps its answers and links to the sign-in page in a new tab.

## API

All routes except the sign-in need a session.

- `POST /login`, `POST /logout`: start and end a staff session
- `GET /api`: welcome message
- `GET /api/patient_listing`: every patient with their latest visit
- `GET /api/patient_listing?date=YYYY-MM-DD`: the visits made on that date
- `GET /api/patients/:number`: a patient's name and age, plus one visit with `?visit=YYYY-MM-DD`
- `POST /api/patients_registration`: register a patient
- `POST /api/vitals`: save a visit's height and weight
- `POST /api/general_assessment`: save a general assessment
- `POST /api/overweight_assessment`: save an overweight assessment

The `POST /api/...` routes accept JSON and answer `201` with `{ message, next }`, where `next` is the page to open. They also accept ordinary form posts and answer with a `303` redirect to that page.

A refused request answers `400` for bad input, `401` without a session, `404` for an unknown patient or visit, and `409` for a duplicate. JSON answers contain `{ message, errors }`, with one message per field in `errors`.

## Tests

```bash
npm test
```

These run without MySQL. They cover the rules, and prove that signed-out visitors get no patient data and that source files are never served.

Two more tests check the queries on a real MySQL server. They **drop and recreate** the database you name, so its name must end in `_test`:

```bash
TEST_MYSQL_DATABASE=laclinica_test npm test
```

## Project structure

- `index.html`: patient registration
- `vitals_form.html`: vitals for a visit
- `general_assessment_form.html`, `overweight_assessment_form.html`: the two assessments
- `patients_listing.html`: patient list and date filter
- `login.html`: staff sign-in
- `app.js`: script shared by the signed-in pages
- `style.css`: styling
- `backend/`
  - `index.js`: Express server and routes
  - `auth.js`: staff sign-in and session checks
  - `rules.js`: validation, BMI, labels and routing
  - `database.js`: MySQL queries
  - `message-page.js`: page for messages shown outside a form
  - `schema.sql`, `setup-db.js`: tables and the setup command
  - `settings.js`, `.env.example`: configuration
  - `hash-password.js`: makes the staff password hash
  - `*.test.js`: tests
- `site/`: the public project page

## Public site

`site/` is the only folder published at https://laclinica.lensor.tech (see `wrangler.jsonc`). It describes the system and collects no patient details. The forms and the backend are not deployed there.

## Limits

laClinica is not finished, so it must not hold real patient records yet. The gaps are listed under "Not built yet".

The BMI labels are adult ranges. They are applied at every age, so they are not meaningful for children.
