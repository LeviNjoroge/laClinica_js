// Reads backend/.env, wherever the command was started from.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });

const settings = {
    host: process.env.MYSQL_HOST || 'localhost',
    port: Number(process.env.MYSQL_PORT) || 3306,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    database: process.env.MYSQL_DATABASE,
};

module.exports = { settings };
