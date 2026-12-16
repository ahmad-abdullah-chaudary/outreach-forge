const { encrypt, decrypt } = require('./security');
const test = 'super-secret-password-123';
const enc = encrypt(test);
console.log('Plain:', test);
console.log('Enc:', enc);
const dec = decrypt(enc);
console.log('Dec:', dec);
if (test === dec) {
    console.log('✅ Encryption logic works.');
} else {
    console.error('❌ Encryption logic FAILED.');
}
