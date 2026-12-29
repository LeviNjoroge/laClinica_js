// Shared by the signed-in pages. The rules live on the server; the pages show what it answers.

const params = new URLSearchParams(location.search);

function element(tag, properties = {}, ...children) {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children); // text is added as text, so a patient's name can never run as HTML
  return node;
}

// Dates are split as text. new Date("2026-12-03") would move a day in some timezones.
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function readableDate(isoDate) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

function today() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}

// Resolves to the answer, or throws an Error that carries `status` and, for forms, `errors` by field name.
async function api(url, body) {
  let response;
  try {
    response = await fetch(url, body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("The server could not be reached. Check the connection, then try again.");
  }
  const answer = await response.json().catch(() => ({}));
  if (response.ok) return answer;
  throw Object.assign(new Error(answer.message || "The server gave an unexpected answer. Try again."), {
    status: response.status,
    errors: answer.errors ?? {},
  });
}

function showMessage(...content) {
  document.getElementById("message").replaceChildren(...content);
}

// Fills in who the form is for. The form stays hidden until the server confirms the patient (and visit).
async function loadPatient() {
  const form = document.querySelector("form.entry");
  const number = params.get("patient");
  const visit = params.get("visit");
  const needsVisit = "needsVisit" in form.dataset;
  try {
    if (!number || (needsVisit && !visit)) {
      throw new Error("This form needs a patient. Choose one from the patient list.");
    }
    const query = needsVisit ? `?visit=${encodeURIComponent(visit)}` : "";
    const patient = await api(`/api/patients/${encodeURIComponent(number)}${query}`);
    if (needsVisit && patient.visit.assessed) {
      throw new Error(`${patient.name} already has an assessment for ${readableDate(visit)}.`);
    }
    if (needsVisit && !patient.visit.page.startsWith(location.pathname)) {
      location.replace(patient.visit.page); // the BMI calls for the other form
      return;
    }
    const facts = [`Patient ${patient.patient_number}, ${patient.age} ${patient.age === 1 ? "year" : "years"} old`];
    if (needsVisit) facts.push(`Visit on ${readableDate(visit)}`, `BMI ${patient.visit.bmi.toFixed(2)}, ${patient.visit.status.toLowerCase()}`);
    document.getElementById("patient").replaceChildren(
      element("strong", { textContent: patient.name }),
      ...facts.map((fact) => element("span", { textContent: fact })),
    );
    form.elements.patient_number.value = patient.patient_number;
    if (needsVisit) form.elements.visit_date.value = visit;
    form.hidden = false;
  } catch (error) {
    if (error.status === 401) return location.assign("/login");
    showMessage(element("p", { textContent: error.message }), element("a", { href: "/patients_listing.html", textContent: "Go to the patient list" }));
  }
}

function clearErrors(form) {
  showMessage();
  form.querySelectorAll(".error").forEach((node) => node.remove());
  form.querySelectorAll("[aria-invalid]").forEach((node) => {
    node.removeAttribute("aria-invalid");
    node.removeAttribute("aria-describedby");
  });
}

function showErrors(form, error) {
  const lines = [element("p", { textContent: error.message })];
  let first;
  for (const [name, message] of Object.entries(error.errors ?? {})) {
    const input = form.querySelector(`[name="${name}"]:not([type="hidden"])`);
    if (!input) { // nothing on the page to put it beside
      if (message !== error.message) lines.push(element("p", { textContent: message }));
      continue;
    }
    const field = input.closest(".field");
    const id = `${name}_error`;
    field.append(element("p", { className: "error", id, textContent: message }));
    field.querySelectorAll("input, textarea").forEach((control) => {
      control.setAttribute("aria-invalid", "true");
      control.setAttribute("aria-describedby", id);
    });
    first ??= input;
  }
  if (error.status === 401) {
    lines.splice(0, 1, element("p", {}, "Your session has ended, so nothing was saved. Your answers are still here: ",
      element("a", { href: "/login", target: "_blank", textContent: "sign in again in a new tab" }), ", then come back and save."));
  }
  showMessage(...lines);
  (first ?? document.getElementById("message")).focus();
}

// Sends the form as JSON. A refusal is shown inside the form and leaves every answer as typed.
document.querySelector("form.entry")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const button = form.querySelector("button");
  if (button.disabled) return;
  button.disabled = true;
  clearErrors(form);
  try {
    const { next } = await api(form.action, Object.fromEntries(new FormData(form)));
    location.assign(next);
  } catch (error) {
    showErrors(form, error);
  } finally {
    button.disabled = false;
  }
});
