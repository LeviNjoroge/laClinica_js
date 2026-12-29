// A small page for the few answers that are not shown inside a form.
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function messagePage(title, messages) {
    return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="noindex" />
    <link rel="icon" href="data:," />
    <link rel="stylesheet" href="/style.css" />
    <title>${escape(title)} | laClinica</title>
  </head>
  <body>
    <main class="narrow">
      <h1>${escape(title)}</h1>
      ${messages.map((m) => `<p>${escape(m)}</p>`).join('\n      ')}
    </main>
  </body>
</html>
`;
}

module.exports = { messagePage };
