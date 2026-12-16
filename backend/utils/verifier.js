const dns = require('dns').promises;
const net = require('net');

const DISPOSABLE_DOMAINS = new Set([
    'mailinator.com', 'tempmail.com', '10minutemail.com', 'guerrillamail.com',
    'yopmail.com', 'trashmail.com', 'throwawaymail.com', 'getnada.com',
    'sharklasers.com', 'dispostable.com', 'fakeinbox.com', 'maildrop.cc'
]);

const ROLE_PREFIXES = new Set([
    'abuse', 'admin', 'billing', 'compliance', 'devnull', 'dns', 'ftp',
    'hostmaster', 'inoc', 'ispfeedback', 'ispsupport', 'list-request',
    'list', 'maildaemon', 'noc', 'noreply', 'no-reply', 'postmaster',
    'privacy', 'registrar', 'root', 'security', 'spam', 'support', 'sysadmin',
    'tech', 'undisclosed-recipients', 'unsubscribe', 'usenet', 'uucp', 'webmaster', 'www'
]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function smtpProbe(mxHost, targetEmail, domain, timeoutMs = 6000) {
    return new Promise((resolve) => {
        const socket = new net.Socket();
        let stage = 0;
        let buffer = '';
        let targetCode = null;
        let catchAllCode = null;
        let settled = false;

        const finish = (result) => {
            if (settled) return;
            settled = true;
            try { socket.destroy(); } catch { /* ignore */ }
            resolve(result);
        };

        const timer = setTimeout(() => finish({ ok: false, reason: 'smtp_timeout' }), timeoutMs);

        socket.on('error', (err) => {
            clearTimeout(timer);
            finish({ ok: false, reason: err.code || 'smtp_connect_error' });
        });

        socket.on('data', (chunk) => {
            buffer += chunk.toString('utf8');
            const lines = buffer.split(/\r?\n/);
            if (lines.length < 2) return;
            const lastComplete = lines[lines.length - 2];
            if (!/^\d{3}\s/.test(lastComplete)) return; // Wait for final multiline response
            buffer = '';
            const code = parseInt(lastComplete.slice(0, 3), 10);

            if (stage === 0 && code === 220) {
                stage = 1;
                socket.write('EHLO outreachforge.local\r\n');
            } else if (stage === 1 && code >= 200 && code < 300) {
                stage = 2;
                socket.write('MAIL FROM:<verify@outreachforge.local>\r\n');
            } else if (stage === 2 && code >= 200 && code < 300) {
                stage = 3;
                socket.write(`RCPT TO:<${targetEmail}>\r\n`);
            } else if (stage === 3) {
                targetCode = code;
                stage = 4;
                const probeAddr = `of_probe_${Math.random().toString(36).slice(2, 10)}@${domain}`;
                socket.write(`RCPT TO:<${probeAddr}>\r\n`);
            } else if (stage === 4) {
                catchAllCode = code;
                clearTimeout(timer);
                try { socket.write('QUIT\r\n'); } catch { /* ignore */ }
                finish({ ok: true, targetCode, catchAllCode });
            } else {
                clearTimeout(timer);
                finish({ ok: false, reason: `smtp_stage_${stage}_code_${code}` });
            }
        });

        socket.connect(25, mxHost);
    });
}

async function verifyEmailLocal(email, { deep = false } = {}) {
    if (!email || typeof email !== 'string') {
        return { email, valid: false, status: 'invalid', reason: 'empty_email', mxHost: null };
    }
    const clean = email.trim().toLowerCase();
    if (!EMAIL_RE.test(clean)) {
        return { email: clean, valid: false, status: 'invalid', reason: 'invalid_syntax', mxHost: null };
    }

    const [localPart, domain] = clean.split('@');
    if (DISPOSABLE_DOMAINS.has(domain)) {
        return { email: clean, valid: false, status: 'invalid', reason: 'disposable_domain', mxHost: null };
    }

    try {
        const mxRecords = await dns.resolveMx(domain);
        if (!mxRecords || mxRecords.length === 0) {
            return { email: clean, valid: false, status: 'invalid', reason: 'no_mx_records', mxHost: null };
        }
        const sorted = [...mxRecords].sort((a, b) => a.priority - b.priority);
        const mxHost = sorted[0].exchange;

        if (deep) {
            const probe = await smtpProbe(mxHost, clean, domain);
            if (probe.ok) {
                if (probe.targetCode >= 500) {
                    return { email: clean, valid: false, status: 'invalid', reason: 'smtp_mailbox_not_found', mxHost, catchAll: false };
                }
                if (probe.catchAllCode >= 200 && probe.catchAllCode < 300) {
                    return { email: clean, valid: true, status: 'risky', reason: 'catch_all_domain', mxHost, catchAll: true };
                }
                if (probe.targetCode >= 200 && probe.targetCode < 300) {
                    if (ROLE_PREFIXES.has(localPart)) {
                        return { email: clean, valid: true, status: 'risky', reason: 'role_account', mxHost, catchAll: false };
                    }
                    return { email: clean, valid: true, status: 'valid', reason: 'smtp_verified', mxHost, catchAll: false };
                }
            }
        }

        if (ROLE_PREFIXES.has(localPart)) {
            return { email: clean, valid: true, status: 'risky', reason: 'role_account', mxHost };
        }
        return { email: clean, valid: true, status: 'valid', reason: 'mx_verified', mxHost };
    } catch (err) {
        return { email: clean, valid: false, status: 'invalid', reason: `dns_error_${err.code || 'lookup_failed'}`, mxHost: null };
    }
}

module.exports = { verifyEmailLocal, smtpProbe };
