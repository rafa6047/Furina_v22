/**
 * Venice AI Scraper
 * Creator: IzzXd
 * Base: https://venice.ai
 * Saluran: https://whatsapp.com/channel/0029VbDyL6d9RZAh3JjEM325
 * Note: pliss guys jangan di klaim 100% buatan lu, lu boleh kok modifikasi trs share lagi tapi tolong jangan ilangin header creator sama ch-nya
 */

const fs = require('fs');
const crypto = require('crypto');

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

const API = "https://api.venice.ai/api/v1";
const SALURAN = "https://whatsapp.com/channel/0029VbDyL6d9RZAh3JjEM325";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function wrap(start, data) {
    return { Creator: "IzzXd", Saluran: SALURAN, time: (Date.now() - start) + "ms", status: true, ...data };
}

function apiKey(key) {
    const k = key || process.env.VENICE_API_KEY;
    if (!k) throw new Error("Butuh API key Venice! Kasih lewat argumen terakhir atau env VENICE_API_KEY (daftar di venice.ai/settings/api)");
    return k;
}

async function req(path, options) {
    const res = await fetch(API + path, {
        ...(options || {}),
        headers: { "User-Agent": UA, "Content-Type": "application/json", ...((options || {}).headers || {}) }
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error("HTTP " + res.status + ": " + ((json && (json.error || json.message)) || "request gagal"));
    return json;
}

async function models(type) {
    _ck();
    const start = Date.now();
    const json = await req("/models" + (type ? "?type=" + encodeURIComponent(type) : ""));
    const data = (json.data || []).map(m => ({
        id: m.id,
        type: m.type || type || "text",
        context_length: m.context_length || (m.model_spec && m.model_spec.availableContextTokens) || null,
        pricing: (m.model_spec && m.model_spec.pricing) || null,
        capabilities: (m.model_spec && m.model_spec.capabilities) || null,
        constraints: (m.model_spec && m.model_spec.constraints) || null
    }));
    return wrap(start, { type: type || "text", total: data.length, data });
}

async function chat(prompt, model, key) {
    _ck();
    const start = Date.now();
    if (!prompt) throw new Error("Masukkan prompt!");
    const json = await req("/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + apiKey(key) },
        body: JSON.stringify({
            model: model || "venice-uncensored",
            messages: [{ role: "user", content: prompt }]
        })
    });
    const choice = (json.choices || [])[0] || {};
    return wrap(start, {
        model: json.model || model || "venice-uncensored",
        result: choice.message ? choice.message.content : null,
        usage: json.usage || null
    });
}

async function image(prompt, model, key) {
    _ck();
    const start = Date.now();
    if (!prompt) throw new Error("Masukkan prompt gambar!");
    const json = await req("/image/generate", {
        method: "POST",
        headers: { Authorization: "Bearer " + apiKey(key) },
        body: JSON.stringify({
            model: model || "venice-sd35",
            prompt,
            width: 1024,
            height: 1024,
            format: "png",
            return_binary: false
        })
    });
    return wrap(start, {
        model: model || "venice-sd35",
        images: json.images || [],
        timing: json.timing || null
    });
}

async function main() {
    const args = process.argv.slice(2);
    const cmd = (args[0] || "models").toLowerCase();
    const start = Date.now();
    try {
        let result;
        if (cmd === "models") result = await models(args[1]);
        else if (cmd === "chat") result = await chat(args.slice(1).join(" "));
        else if (cmd === "image") result = await image(args.slice(1).join(" "));
        else {
            console.log(`Usage:
 node venice.js models [text|image|video|audio]
 node venice.js chat <prompt>
 node venice.js image <prompt>`);
            return;
        }
        console.log(JSON.stringify(result, null, 2));
    } catch (err) {
        console.log(JSON.stringify({
            Creator: "IzzXd", Saluran: SALURAN,
            time: (Date.now() - start) + "ms", status: false, error: err.message
        }, null, 2));
        process.exit(1);
    }
}

module.exports = { models, chat, image };

if (require.main === module) {
    main();
}
