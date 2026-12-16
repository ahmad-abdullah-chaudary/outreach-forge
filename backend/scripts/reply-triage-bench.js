/**
 * Reply-triage workload.
 *
 * ReplyMonitor classifies every inbound message with analyzeSentiment before it
 * decides whether to stop a sequence or notify the campaign owner. This replays
 * a realistic batch of replies through that hot path so it can be profiled and
 * ported without needing a live IMAP mailbox.
 *
 * Run: node scripts/reply-triage-bench.js
 */
const { analyzeSentiment } = require('../utils/engine-vitals');

const OPENERS = [
    'Thanks for reaching out.',
    'Hi there,',
    'Hello,',
    'Good morning,',
    'Hey,',
    'Thanks for the note.',
    'Appreciate the follow-up.',
    'Sorry for the delayed response.',
];

const BODIES = [
    'This looks interesting. Can we set up a demo next week? I am available Tuesday or Thursday.',
    'Please remove me from your list and do not contact me again.',
    'I am out of office until Monday and will be back on the 12th.',
    'What does pricing look like for a team of 20? Send me the details and I will review.',
    'Not interested right now, but maybe later this year.',
    'Happy to talk. My calendar is open Friday afternoon for a quick call.',
    'We already have a vendor for this. Thanks anyway.',
    'Automatic reply: I am on vacation and will have limited access to email.',
    'Could you tell me more about the integration and the cost?',
    'Wrong person, please stop emailing this address.',
    'Let us schedule a Zoom meeting to walk through the proposal.',
    'I will pass this along to the right teammate.',
    'Unsubscribe.',
    'Sounds good, send over a calendar invite for next week.',
    'We are not evaluating new tools this quarter.',
    'Interested! Please call me tomorrow morning to discuss a demo.',
    'Your message was received. I am currently traveling and will reply when I return.',
    'No thanks.',
    'That price is higher than expected. Can you send a quote for the smaller plan?',
    'I have copied our operations lead, who owns this decision.',
    'Please cease all communication with our company.',
    'Sure, happy to chat. What times work for you?',
    'I am sick leave today, back tomorrow.',
    'This is relevant. Can you share a case study and pricing?',
    'Do not contact me again.',
    'Let me check with my team and get back to you.',
    'We might be interested in a demo in a few months.',
    'Kindly remove this address from your database.',
    'I would like to book a meeting to see the platform.',
    'No budget for this right now.',
];

const SIGNOFFS = [
    'Best,',
    'Thanks,',
    'Regards,',
    'Cheers,',
    '-',
    'Sent from my iPhone',
    'Have a great day.',
    'Talk soon,',
];

// Deterministic LCG, so every replay of the workload drives the same calls.
function makeRandom(seed) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 0x100000000;
    };
}

function buildMessages(count) {
    const random = makeRandom(0x0f0f0f0f);
    const messages = [];
    for (let i = 0; i < count; i++) {
        const opener = OPENERS[Math.floor(random() * OPENERS.length)];
        const body = BODIES[Math.floor(random() * BODIES.length)];
        const signoff = SIGNOFFS[Math.floor(random() * SIGNOFFS.length)];
        const reference = `Re: Outreach sequence step ${1 + Math.floor(random() * 10)}`;
        const filler = random() < 0.5
            ? ' This is in response to the message about the outreach platform and the follow-up sequence.'
            : '';
        messages.push(`${opener}\n\n${body}${filler} Reference ${i}-${reference}.\n\n${signoff}`);
    }
    return messages;
}

function main() {
    const messages = buildMessages(Number(process.env.TRIAGE_MESSAGES || 20000));
    const buckets = { interested: 0, opt_out: 0, ooo: 0, neutral: 0 };
    const started = process.hrtime.bigint();
    for (const text of messages) {
        const bucket = analyzeSentiment(text);
        buckets[bucket] = (buckets[bucket] || 0) + 1;
    }
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
    console.log(`triaged ${messages.length} replies in ${elapsedMs.toFixed(1)} ms`);
    console.log(JSON.stringify(buckets));
}

main();
