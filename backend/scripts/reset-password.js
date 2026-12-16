/**
 * Emergency password reset utility.
 * Run: node scripts/reset-password.js
 */
const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');
const dotenv = require('dotenv');
dotenv.config();

const prisma = new PrismaClient();

async function reset() {
    const TARGET_EMAIL = 'ahmadabdullahchaudary@gmail.com';
    const NEW_PASSWORD = 'T18074576outreachforgeaaclz@@';

    const hash = await bcrypt.hash(NEW_PASSWORD, 12);

    const user = await prisma.user.update({
        where: { email: TARGET_EMAIL },
        data: { password: hash, active: true }
    });

    console.log('\n✅ Password reset successful!');
    console.log('─────────────────────────────────────────');
    console.log(`  Email    : ${user.email}`);
    console.log(`  Password : ${NEW_PASSWORD}`);
    console.log('─────────────────────────────────────────');
    console.log('  ⚠️  Change this password immediately after logging in.');
    console.log('  Settings → Security → Change Password\n');

    await prisma.$disconnect();
}

reset().catch(e => {
    console.error('[RESET ERROR]', e.message);
    process.exit(1);
});
