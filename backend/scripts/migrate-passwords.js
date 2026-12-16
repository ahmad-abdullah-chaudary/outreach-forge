/**
 * Security Migration: Hash all existing plaintext passwords with bcrypt.
 * Run this ONCE after deploying the security update.
 * Usage: node scripts/migrate-passwords.js
 */
const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');
const dotenv = require('dotenv');
dotenv.config();

const prisma = new PrismaClient();
const BCRYPT_ROUNDS = 12;

async function migratePasswords() {
    console.log('[SECURITY MIGRATION] Starting password hashing migration...');

    const users = await prisma.user.findMany({ select: { id: true, email: true, role: true, password: true } });
    let migrated = 0;
    let skipped = 0;

    for (const user of users) {
        // Detect if already hashed (bcrypt hashes start with $2b$)
        if (user.password && user.password.startsWith('$2b$')) {
            console.log(`  [SKIP] ${user.email} — already hashed`);
            skipped++;
            continue;
        }

        // Determine new password based on old value
        let newPlaintext;
        if (!user.password || user.password === 'demo') {
            // Replace weak/missing passwords with a secure default
            newPlaintext = user.role === 'admin' ? 'ChangeMe@Admin2026!' : 'ChangeMe@Staff2026!';
            console.log(`  [WARN] ${user.email} had weak/missing password. Setting secure default. MUST CHANGE VIA SETTINGS.`);
        } else {
            // Hash the existing password (in case it was set securely but without hashing)
            newPlaintext = user.password;
            console.log(`  [MIGRATE] ${user.email} — hashing existing password`);
        }

        const hash = await bcrypt.hash(newPlaintext, BCRYPT_ROUNDS);
        await prisma.user.update({ where: { id: user.id }, data: { password: hash } });
        migrated++;
    }

    console.log(`\n[SECURITY MIGRATION] Complete.`);
    console.log(`  Migrated: ${migrated} users`);
    console.log(`  Skipped:  ${skipped} users (already secure)`);
    console.log(`\n  IMPORTANT: Admin login: admin@forge.io / ChangeMe@Admin2026!`);
    console.log(`  Please change this password immediately via Settings > Security.`);
    await prisma.$disconnect();
}

migratePasswords().catch(e => {
    console.error('[MIGRATION ERROR]', e.message);
    process.exit(1);
});
