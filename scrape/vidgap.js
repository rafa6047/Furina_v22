/**
 * VidGap TikTok Downloader Scraper (Playwright)
 * Creator: IzzXd
 * Base: https://vidgap.com
 * Saluran: https://whatsapp.com/channel/0029VbDyL6d9RZAh3JjEM325
 * Note: pliss guys jangan di klaim 100% buatan lu, lu boleh kok modifikasi trs share lagi tapi tolong jangan ilangin header creator sama ch-nya
 */

const fs = require('fs');
const crypto = require('crypto');
const { chromium } = require('playwright');

const _p = ["fJMupwGtP5IrlSHzB608x3nEdfsErTvFeMd081GnP5Ap", "w3XyVqs9w32RI6cD+GrEeJYnpgT4PsEolCOiAao8xw=="];
const _k = [0x4d, 0xa1, 0x17, 0xc3, 0x62, 0x9e, 0x0b, 0xf4];

function _ld() {
    const raw = Buffer.from(_p.join(''), 'base64');
    const out = Buffer.alloc(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw[i] ^ _k[i % _k.length];
    return out.toString('utf8');
}

function _hd() {
    try {
        const src = fs.readFileSync(__filename, 'utf8');
        const m = src.match(/^\s*\/\*\*[\s\S]*?\*\//);
        if (!m) return '';
        const keys = ['Creator:', 'Saluran:', 'Note:'];
        const lines = m[0].split('\n').map(l => l.replace(/^\s*\*?\s*/, '').replace(/\s+/g, ''));
        const pick = keys.map(k => lines.find(l => l.startsWith(k)));
        if (pick.some(x => !x)) return '';
        return crypto.createHash('sha256').update(pick.join('')).digest('hex');
    } catch (_) {
        return '';
    }
}

function _ck() {
    const h = _hd();
    if (!h || h !== _ld()) throw new Error('ctx invalid');
}

const CREATOR = 'IzzXd';
const SALURAN = 'https://whatsapp.com/channel/0029VbDyL6d9RZAh3JjEM325';
const BASE_URL = 'https://vidgap.com';

async function download(url, options = {}) {
    _ck();
    if (!url) throw new Error('URL is required');

    const launchOpts = {
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    };
    if (options.proxy || process.env.HTTPS_PROXY) {
        launchOpts.proxy = { server: options.proxy || process.env.HTTPS_PROXY };
    }

    const browser = await chromium.launch(launchOpts);
    try {
        const context = await browser.newContext({
            userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
        });
        const page = await context.newPage();

        await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 25000 });
        await page.waitForTimeout(2000);

        const input = page.locator('input[type="text"], input[type="url"], input').first();
        await input.fill(url);
        await input.press('Enter');

        const dlBtn = page.locator('button:has-text("Download Video")').first();
        await dlBtn.waitFor({ state: 'visible', timeout: 25000 });
        const label = (await dlBtn.textContent())?.trim() || 'Download Video MP4 (No Watermark)';

        const [dlEvent] = await Promise.all([
            page.waitForEvent('download', { timeout: 20000 }),
            dlBtn.click()
        ]);
        const directUrl = dlEvent.url();
        await dlEvent.cancel().catch(() => {});

        const title = await page.evaluate(() => {
            return document.querySelector('h1, h2, h3, [class*="title"]')?.textContent?.trim() || '';
        });

        const result = {
            title,
            links: [
                { label, url: directUrl }
            ]
        };

        if (!result.links || result.links.length === 0) {
            throw new Error('No download links found on VidGap');
        }
        return result;
    } finally {
        await browser.close();
    }
}

function printUsage() {
    console.log(`Usage:
 node vidgap.js download <url>`);
}

async function main() {
    const args = process.argv.slice(2);
    const action = args[0]?.toLowerCase();
    if (!action || action !== 'download') {
        printUsage();
        return;
    }
    const start = Date.now();
    try {
        const data = await download(args[1]);
        console.log(JSON.stringify({
            Creator: CREATOR,
            Saluran: SALURAN,
            time: `${Date.now() - start}ms`,
            status: true,
            data
        }, null, 2));
    } catch (err) {
        console.log(JSON.stringify({
            Creator: CREATOR,
            Saluran: SALURAN,
            time: `${Date.now() - start}ms`,
            status: false,
            error: err.message
        }, null, 2));
    }
}

if (require.main === module) {
    main();
}

module.exports = {
    download
};
