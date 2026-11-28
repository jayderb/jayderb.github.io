#!/usr/bin/env node
/* Grant or revoke seller-desk access for an account that already exists.
   The person signs up on the site first. This only sets is_admin on the
   SQLite row DATABASE_PATH points at — it does not create a password.

     node scripts/grant-admin.js seller@example.com
     node scripts/grant-admin.js seller@example.com --revoke

   On Render, where this file is not next to the live database, set
   ADMIN_EMAILS to a comma-separated list of account emails instead.
*/

require('dotenv').config();
const { getUserByEmail, setUserAdmin } = require('../src/db/database');

const email = String(process.argv[2] || '').trim().toLowerCase();
const revoke = process.argv.includes('--revoke');

if (!email || email.startsWith('-')) {
    console.error('Usage: node scripts/grant-admin.js <email> [--revoke]');
    process.exit(1);
}

const user = getUserByEmail(email);
if (!user) {
    console.error(`No account for ${email}. They need to sign up on the site first.`);
    process.exit(1);
}

const ok = setUserAdmin(user.id, !revoke);
if (!ok) {
    console.error('Could not update that account.');
    process.exit(1);
}

console.log(revoke ? `Admin removed from ${user.email}.` : `Admin granted to ${user.email}.`);
