#!/usr/bin/env node
/* Grant or revoke seller-desk access for an account that already exists.
   The person signs up on the site first. This only sets is_admin on the
   account the API is using (SQLite, or Firestore when that backend is on).
   It does not create a password.

     node scripts/grant-admin.js seller@example.com
     node scripts/grant-admin.js seller@example.com --revoke

   On Render, sign up first, set ADMIN_EMAILS to that account's email,
   and restart the service. Startup marks existing accounts only.
*/

require('dotenv').config();
const { getUserByEmail, setUserAdmin } = require('../src/db/database');

const email = String(process.argv[2] || '').trim().toLowerCase();
const revoke = process.argv.includes('--revoke');

if (!email || email.startsWith('-')) {
    console.error('Usage: node scripts/grant-admin.js <email> [--revoke]');
    process.exit(1);
}

async function main() {
    const user = await getUserByEmail(email);
    if (!user) {
        console.error(`No account for ${email}. They need to sign up on the site first.`);
        process.exit(1);
    }

    const ok = await setUserAdmin(user.id, !revoke);
    if (!ok) {
        console.error('Could not update that account.');
        process.exit(1);
    }

    console.log(revoke ? `Admin removed from ${user.email}.` : `Admin granted to ${user.email}.`);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
