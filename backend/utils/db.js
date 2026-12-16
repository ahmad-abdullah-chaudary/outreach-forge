const JSON_FIELDS_BY_MODEL = {
    Campaign: ['domain_pool', 'inbox_pool', 'send_days'],
    SequenceStep: ['variables', 'variants'],
    Lead: ['custom_fields'],
    Webhook: ['events']
};

function isDesktopMode() {
    return process.env.OUTREACHFORGE_DESKTOP === '1';
}

function serializeModelData(model, data) {
    if (!data || typeof data !== 'object') return data;
    const fields = JSON_FIELDS_BY_MODEL[model];
    if (!fields) return data;
    const copy = Array.isArray(data) ? data.map(item => serializeModelData(model, item)) : { ...data };
    if (Array.isArray(copy)) return copy;
    for (const f of fields) {
        if (copy[f] !== undefined && copy[f] !== null && typeof copy[f] !== 'string') {
            copy[f] = JSON.stringify(copy[f]);
        }
    }
    return copy;
}

function deserializeRecord(model, rec) {
    if (!rec || typeof rec !== 'object') return rec;
    if (Array.isArray(rec)) return rec.map(r => deserializeRecord(model, r));
    const fields = JSON_FIELDS_BY_MODEL[model];
    if (fields) {
        for (const f of fields) {
            if (typeof rec[f] === 'string') {
                try { rec[f] = JSON.parse(rec[f]); } catch { /* keep string */ }
            }
        }
    }
    // Nested relations
    if (Array.isArray(rec.steps)) rec.steps = rec.steps.map(s => deserializeRecord('SequenceStep', s));
    if (rec.sequence && typeof rec.sequence === 'object') rec.sequence = deserializeRecord('Sequence', rec.sequence);
    if (rec.campaign && typeof rec.campaign === 'object') rec.campaign = deserializeRecord('Campaign', rec.campaign);
    return rec;
}

function stripInsensitive(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(stripInsensitive);
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
        if (k === 'mode' && v === 'insensitive') continue;
        out[k] = stripInsensitive(v);
    }
    return out;
}

let cachedPrisma = null;

function getPrisma() {
    if (cachedPrisma) return cachedPrisma;

    if (!isDesktopMode()) {
        const { PrismaClient } = require('@prisma/client');
        cachedPrisma = new PrismaClient();
        return cachedPrisma;
    }

    const { PrismaClient: SqlitePrismaClient } = require('../generated/sqlite-client');
    const base = new SqlitePrismaClient();

    cachedPrisma = base.$extends({
        query: {
            $allModels: {
                async $allOperations({ model, operation, args, query }) {
                    const nextArgs = args ? { ...args } : {};
                    if (nextArgs.where) nextArgs.where = stripInsensitive(nextArgs.where);
                    if (nextArgs.data) nextArgs.data = serializeModelData(model, nextArgs.data);
                    if (model === 'Sequence' && nextArgs.data?.steps?.create) {
                        nextArgs.data = {
                            ...nextArgs.data,
                            steps: {
                                ...nextArgs.data.steps,
                                create: serializeModelData('SequenceStep', nextArgs.data.steps.create)
                            }
                        };
                    }
                    const result = await query(nextArgs);
                    return deserializeRecord(model, result);
                }
            }
        }
    });

    return cachedPrisma;
}

module.exports = { getPrisma, isDesktopMode };
