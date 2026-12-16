/**
 * FIX: Each inbox must authenticate with its OWN email address.
 * 
 * Currently:
 *   - inbox 'ahmad@azodesk.com' is authenticating as 'founder@azodesk.com' ← WRONG
 *   - inbox 'founder@azodesk.com' is authenticating as 'founder@azodesk.com' ← OK
 * 
 * For Hostinger, you need a separate SMTP password for ahmad@azodesk.com.
 * This script will show the current mismatch and fix it IF the passwords match.
 * Otherwise you need to update the smtp_user for ahmad@azodesk.com in the UI.
 */

const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

(async () => {
    const inboxes = await p.inbox.findMany();

    console.log('=== IDENTITY MISMATCH CHECK ===');
    let hasMismatch = false;

    inboxes.forEach(i => {
        const match = i.email === i.smtp_user;
        console.log(`${match ? '✅' : '❌ MISMATCH'} Inbox: ${i.email} | Auth as: ${i.smtp_user}`);
        if (!match) hasMismatch = true;
    });

    if (hasMismatch) {
        console.log('\n⚠️  ACTION REQUIRED:');
        console.log('Go to Outreach Forge → Inboxes → Edit each inbox with ❌ MISMATCH');
        console.log('Set the SMTP Username to match the inbox email address.');
        console.log('In Hostinger: create/check the email account for ahmad@azodesk.com separately.');
        console.log('Each inbox needs its OWN Hostinger email password, not the shared one.');
    } else {
        console.log('\n✅ All inboxes have matching identities.');
    }

    await p.$disconnect();
})();
