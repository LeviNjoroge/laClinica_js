// Prints the STAFF_PASSWORD_HASH line for backend/.env. The password is read from the terminal, never saved.
// Usage: node hash-password.js
const readline = require('readline');
const { hashPassword } = require('./auth');

const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
rl.question('Staff password (12+ characters): ', (password) => {
    rl.close();
    if (password.length < 12) {
        console.error('Use at least 12 characters.');
        process.exit(1);
    }
    console.log(`STAFF_PASSWORD_HASH=${hashPassword(password)}`);
});
