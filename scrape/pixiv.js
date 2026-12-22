/**
 * Pixiv Search & Artwork Downloader
 * Creator: IzzXd
 * Base: https://www.pixiv.net
 * Saluran: https://whatsapp.com/channel/0029VbDyL6d9RZAh3JjEM325
 * Note: pliss guys jangan di klaim 100% buatan lu, lu boleh kok modifikasi trs share lagi tapi tolong jangan ilangin header creator sama ch-nya
 */

const fs = require('fs');
const crypto = require('crypto');
const axios = require('axios');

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
const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Referer': 'https://www.pixiv.net/',
    'Accept-Language': 'en-US,en;q=0.9'
};

function toDirectPximg(url) {
    if (!url) return '';
    return String(url).replace('https://i.pximg.net/', 'https://i.pixiv.re/');
}

function extractIllustId(input) {
    const str = String(input || '').trim();
    if (/^\d+$/.test(str)) return str;
    const m = str.match(/artworks\/(\d+)/) || str.match(/illust_id=(\d+)/);
    return m ? m[1] : null;
}

async function search(query, options = {}) {
    _ck();
    const t0 = Date.now();
    try {
        const q = String(query || '').trim();
        if (!q) throw new Error('Parameter query wajib diisi');
        const page = Math.max(1, parseInt(options.page, 10) || 1);
        const mode = ['safe', 'r18', 'all'].includes(options.mode) ? options.mode : 'all';
        const limit = Math.max(1, Math.min(60, parseInt(options.limit, 10) || 20));

        const url = `https://www.pixiv.net/ajax/search/artworks/${encodeURIComponent(q)}`;
        const res = await axios.get(url, {
            params: {
                word: q,
                order: 'date_d',
                mode,
                p: page,
                s_mode: 's_tag',
                type: 'all'
            },
            headers: HEADERS,
            timeout: 20000
        });

        const data = res.data;
        if (!data || data.error) {
            throw new Error(data?.message || 'Gagal mencari di Pixiv');
        }

        const rawItems = data.body?.illustManga?.data || [];
        const items = rawItems
            .filter(it => it && it.id && !it.isAdContainer)
            .slice(0, limit)
            .map(it => ({
                id: String(it.id),
                title: it.title || '',
                author: it.userName || '',
                userId: String(it.userId || ''),
                tags: Array.isArray(it.tags) ? it.tags : [],
                pageCount: it.pageCount || 1,
                isR18: it.xRestrict === 1,
                url: `https://www.pixiv.net/artworks/${it.id}`,
                image: toDirectPximg(it.url)
            }));

        return {
            Creator: CREATOR,
            Saluran: SALURAN,
            time: `${Date.now() - t0}ms`,
            status: true,
            query: q,
            page,
            mode,
            total: items.length,
            result: items
        };
    } catch (e) {
        return {
            Creator: CREATOR,
            Saluran: SALURAN,
            time: `${Date.now() - t0}ms`,
            status: false,
            error: e?.response?.data?.message || e.message || String(e)
        };
    }
}

async function download(urlOrId) {
    _ck();
    const t0 = Date.now();
    try {
        const id = extractIllustId(urlOrId);
        if (!id) throw new Error('URL atau ID artwork Pixiv tidak valid');

        const [detailRes, pagesRes] = await Promise.all([
            axios.get(`https://www.pixiv.net/ajax/illust/${id}`, { headers: HEADERS, timeout: 20000 }),
            axios.get(`https://www.pixiv.net/ajax/illust/${id}/pages`, { headers: HEADERS, timeout: 20000 })
        ]);

        const detail = detailRes.data?.body;
        if (!detail || detailRes.data?.error) {
            throw new Error(detailRes.data?.message || 'Artwork Pixiv tidak ditemukan');
        }

        const pages = Array.isArray(pagesRes.data?.body) ? pagesRes.data.body : [];
        const images = pages.map((p, idx) => ({
            page: idx + 1,
            width: p.width,
            height: p.height,
            url: toDirectPximg(p.urls?.original || p.urls?.regular || p.urls?.small)
        }));

        return {
            Creator: CREATOR,
            Saluran: SALURAN,
            time: `${Date.now() - t0}ms`,
            status: true,
            result: {
                id: String(detail.illustId || id),
                title: detail.illustTitle || detail.title || '',
                author: detail.userName || '',
                userId: String(detail.userId || ''),
                tags: (detail.tags?.tags || []).map(t => t.tag),
                likeCount: detail.likeCount || 0,
                bookmarkCount: detail.bookmarkCount || 0,
                viewCount: detail.viewCount || 0,
                pageCount: detail.pageCount || images.length,
                url: `https://www.pixiv.net/artworks/${id}`,
                images
            }
        };
    } catch (e) {
        return {
            Creator: CREATOR,
            Saluran: SALURAN,
            time: `${Date.now() - t0}ms`,
            status: false,
            error: e?.response?.data?.message || e.message || String(e)
        };
    }
}

if (require.main === module) {
    const [, , action, ...rest] = process.argv;
    if (!action || rest.length === 0) {
        console.log('Usage:');
        console.log(' node pixiv.js search <query>');
        console.log(' node pixiv.js download <url_or_id>');
        process.exit(1);
    }
    const fn = action === 'search' ? search(rest.join(' ')) : download(rest[0]);
    fn.then(r => console.log(JSON.stringify(r, null, 2)));
}

module.exports = { search, download };
