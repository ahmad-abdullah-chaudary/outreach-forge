const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');
const prisma = new PrismaClient();

const BCRYPT_ROUNDS = 12;

async function main() {
    console.log('🌱 Seeding database...');

    const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'Admin@Outreach2026!';
    const adminHash = await bcrypt.hash(adminPassword, BCRYPT_ROUNDS);
    const staffHash = await bcrypt.hash('Staff@Outreach2026!', BCRYPT_ROUNDS);

    console.log(`🔐 Default admin login: admin@forge.io / ${adminPassword}`);
    console.log(`   Change password via Settings after first login.`);

    // Check if data already exists
    const existingUser = await prisma.user.findUnique({ where: { email: 'admin@forge.io' } });
    if (existingUser) {
        console.log('⚠️  Database already seeded. Skipping...');
        
        // Update settings if they exist
        await prisma.setting.upsert({
            where: { key: 'global_settings' },
            update: { value: JSON.stringify({
                app_url: 'http://localhost:5173',
                queue_concurrency: 5,
                inter_email_delay_min: 30,
                inter_email_delay_max: 120,
                warmup_pool_min: 20,
                tracking_pixel: false,
                data_retention_days: 365,
                physical_address: '123 OutReachForge HQ',
                unsubscribe_page_url: 'http://localhost:5173/unsubscribe'
            })},
            create: { key: 'global_settings', value: JSON.stringify({
                app_url: 'http://localhost:5173',
                queue_concurrency: 5,
                inter_email_delay_min: 30,
                inter_email_delay_max: 120,
                warmup_pool_min: 20,
                tracking_pixel: false,
                data_retention_days: 365,
                physical_address: '123 OutReachForge HQ',
                unsubscribe_page_url: 'http://localhost:5173/unsubscribe'
            })}
        });
        
        console.log('✅ Settings updated.');
        return;
    }

    // 1. Users
    await prisma.user.create({
        data: { name: 'Alex Morgan', email: 'admin@forge.io', password: adminHash, role: 'admin', active: true }
    });
    await prisma.user.create({
        data: { name: 'Jordan Lee', email: 'jordan@forge.io', password: staffHash, role: 'campaign_manager', active: true }
    });
    await prisma.user.create({
        data: { name: 'Casey Wu', email: 'casey@forge.io', password: staffHash, role: 'viewer', active: false }
    });

    // 2. Domains
    await prisma.domain.create({ data: { domain_name: 'outreach-forge1.com', spf_verified: true, dkim_verified: true, dmarc_verified: true, daily_limit: 1200, reputation_score: 0.91, status: 'active', bounce_rate: 0.018, spam_rate: 0.0006 }});
    await prisma.domain.create({ data: { domain_name: 'outreach-forge2.io', spf_verified: true, dkim_verified: true, dmarc_verified: true, daily_limit: 1000, reputation_score: 0.78, status: 'warming', bounce_rate: 0.022, spam_rate: 0.0009 }});
    await prisma.domain.create({ data: { domain_name: 'reach-signal.com', spf_verified: true, dkim_verified: false, dmarc_verified: true, daily_limit: 800, reputation_score: 0.45, status: 'paused', bounce_rate: 0.048, spam_rate: 0.0024 }});

    // 3. Inboxes
    await prisma.inbox.create({ data: { email: 'alex@outreach-forge1.com', display_name: 'Alex Foster', domainId: (await prisma.domain.findFirst({ where: { domain_name: 'outreach-forge1.com' } })).id, provider: 'Google Workspace', smtp_host: 'smtp.gmail.com', smtp_port: 587, smtp_user: 'alex@outreach-forge1.com', smtp_pass: 'encrypted-placeholder', status: 'active', warmup_day: 25, warmup_complete: true, daily_limit: 35, health_score: 0.93, imap_idle: true }});
    await prisma.inbox.create({ data: { email: 'diana@outreach-forge1.com', display_name: 'Diana West', domainId: (await prisma.domain.findFirst({ where: { domain_name: 'outreach-forge1.com' } })).id, provider: 'Google Workspace', smtp_host: 'smtp.gmail.com', smtp_port: 587, smtp_user: 'diana@outreach-forge1.com', smtp_pass: 'encrypted-placeholder', status: 'active', warmup_day: 22, warmup_complete: true, daily_limit: 35, health_score: 0.88, imap_idle: true }});
    await prisma.inbox.create({ data: { email: 'ryan@outreach-forge2.io', display_name: 'Ryan Park', domainId: (await prisma.domain.findFirst({ where: { domain_name: 'outreach-forge2.io' } })).id, provider: 'Microsoft 365', smtp_host: 'smtp.office365.com', smtp_port: 587, smtp_user: 'ryan@outreach-forge2.io', smtp_pass: 'encrypted-placeholder', status: 'warming', warmup_day: 12, warmup_complete: false, daily_limit: 20, health_score: 0.67 }});
    await prisma.inbox.create({ data: { email: 'lena@outreach-forge2.io', display_name: 'Lena Moore', domainId: (await prisma.domain.findFirst({ where: { domain_name: 'outreach-forge2.io' } })).id, provider: 'Microsoft 365', smtp_host: 'smtp.office365.com', smtp_port: 587, smtp_user: 'lena@outreach-forge2.io', smtp_pass: 'encrypted-placeholder', status: 'warming', warmup_day: 8, warmup_complete: false, daily_limit: 10, health_score: 0.54 }});

    // 4. Sequences
    const seq1 = await prisma.sequence.create({ data: { name: 'Classic 5-Step SaaS', steps: { create: [
        { step: 1, delay_days: 0, subject: 'Quick question about {{company}}', body: 'Hi {{first_name}},\n\nI came across {{company}} and noticed you\'re doing interesting work.\n\nWorth a 15-min chat?\n\n{{sender_name}}', variables: ['first_name', 'company', 'sender_name'] },
        { step: 2, delay_days: 3, subject: 'Re: Quick question', body: 'Hi {{first_name}},\n\nJust following up — did it land in the right place?\n\n{{sender_name}}' },
        { step: 3, delay_days: 6, subject: '{{first_name}} — one more thought', body: 'Hi {{first_name}},\n\nSharing one thing before I stop reaching out.\n\n{{sender_name}}' },
        { step: 4, delay_days: 10, subject: 'Checking in', body: 'Hi {{first_name}},\n\nStill open to connecting if the timing is right.\n\n{{sender_name}}' },
        { step: 5, delay_days: 14, subject: 'Last note from me', body: 'Hi {{first_name}},\n\nI\'ll leave you alone after this.\n\n{{sender_name}}' }
    ]}}});

    const seq2 = await prisma.sequence.create({ data: { name: 'Aggressive 3-Touch', steps: { create: [
        { step: 1, delay_days: 0, subject: '{{first_name}}, quick question', body: 'Hey {{first_name}},\n\nHave 10 mins this week?\n\n{{sender_name}}' },
        { step: 2, delay_days: 2, subject: 'Re:', body: '{{first_name}} — just bumping this up.\n\n{{sender_name}}' },
        { step: 3, delay_days: 5, subject: 'Last check-in', body: 'If timing isn\'t right — totally fine.\n\n{{sender_name}}' }
    ]}}});

    // 5. Campaigns
    const domain1 = await prisma.domain.findFirst({ where: { domain_name: 'outreach-forge1.com' } });
    const domain2 = await prisma.domain.findFirst({ where: { domain_name: 'outreach-forge2.io' } });
    const inbox1 = await prisma.inbox.findFirst({ where: { email: 'alex@outreach-forge1.com' } });
    const inbox2 = await prisma.inbox.findFirst({ where: { email: 'diana@outreach-forge1.com' } });

    await prisma.campaign.create({ data: { name: 'SaaS Founders Q1', status: 'draft', sequenceId: seq1.id, domain_pool: [domain1.id, domain2.id], inbox_pool: [inbox1.id, inbox2.id], daily_limit: 200, send_window_start: '08:00', send_window_end: '18:00' }});
    await prisma.campaign.create({ data: { name: 'E-Commerce Outreach', status: 'draft', sequenceId: seq2.id, domain_pool: [domain1.id], inbox_pool: [inbox1.id], daily_limit: 150 }});

    // 6. Settings
    await prisma.setting.upsert({
        where: { key: 'global_settings' },
        create: { key: 'global_settings', value: JSON.stringify({
            app_url: 'http://localhost:5173',
            queue_concurrency: 5,
            inter_email_delay_min: 30,
            inter_email_delay_max: 120,
            warmup_pool_min: 20,
            tracking_pixel: false,
            data_retention_days: 365,
            physical_address: '123 OutReachForge HQ',
            unsubscribe_page_url: 'http://localhost:5173/unsubscribe'
        })},
        update: { value: JSON.stringify({
            app_url: 'http://localhost:5173',
            queue_concurrency: 5,
            inter_email_delay_min: 30,
            inter_email_delay_max: 120,
            warmup_pool_min: 20,
            tracking_pixel: false,
            data_retention_days: 365,
            physical_address: '123 OutReachForge HQ',
            unsubscribe_page_url: 'http://localhost:5173/unsubscribe'
        })}
    });

    console.log('✅ Seeding complete.');
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
