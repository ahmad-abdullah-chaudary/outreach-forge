const crypto = require('crypto');
const path = require('path');
const dotenv = require('dotenv');

// Load .env relative to this file's directory (backend/)
dotenv.config({ path: path.join(__dirname, '.env') });

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;

// PRD 9.2: SMTP_ENCRYPTION_KEY required
const ENCRYPTION_KEY = process.env.SMTP_ENCRYPTION_KEY;

if (!ENCRYPTION_KEY || ENCRYPTION_KEY.length < 32) {
    if (process.env.NODE_ENV === 'production') {
        throw new Error('FATAL: SMTP_ENCRYPTION_KEY must be at least 32 characters in production.');
    } else {
        console.warn('⚠️ [SECURITY] Using weak/missing SMTP_ENCRYPTION_KEY. NOT SAFE FOR PRODUCTION.');
    }
}

// Ensure key is exactly 32 bytes for AES-256
const KEY = crypto.createHash('sha256').update(String(ENCRYPTION_KEY || 'forge-static-dev-key-32-chars-long')).digest();

function encrypt(text) {
    if (!text) return null;
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, KEY, iv);
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag().toString('hex');
    // Store as IV:AUTH_TAG:ENCRYPTED
    return `${iv.toString('hex')}:${authTag}:${encrypted}`;
}

function decrypt(text) {
    if (!text) return null;
    try {
        const [ivHex, authTagHex, encryptedText] = text.split(':');
        if (!ivHex || !authTagHex || !encryptedText) return text; // Probably already plaintext

        const iv = Buffer.from(ivHex, 'hex');
        const authTag = Buffer.from(authTagHex, 'hex');
        const decipher = crypto.createDecipheriv(ALGORITHM, KEY, iv);
        decipher.setAuthTag(authTag);
        let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
        decrypted += decipher.final('utf8');
        return decrypted;
    } catch (e) {
        console.error('Decryption failed, likely plaintext or invalid key');
        return text;
    }
}

module.exports = { encrypt, decrypt };
