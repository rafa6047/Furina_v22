/**
 * Name    : IDE Lyric 3
 * Bot     : Alya Ai
 * Creator : Sinjuganteng
 * Usage   : .idelyric3 About You The 1975 0:01 0:33 [hitam|putih] [60fps|120fps]
**/

const handler = async (m, { sock }) => {
    const { createCanvas, loadImage, GlobalFonts } = await import('@napi-rs/canvas')
    const { spawn, spawnSync } = await import('child_process')
    const { default: fs } = await import('fs')
    const { default: os } = await import('os')
    const { default: path } = await import('path')

    const COMMAND = 'idelyric3'
    // Adaptasi Furina: binary ffmpeg dari dependency Furina bila ffmpeg sistem tidak ada di PATH.
    const FFMPEG_BIN = (() => {
        try {
            const inst = require('@ffmpeg-installer/ffmpeg')
            if (inst && inst.path && fs.existsSync(inst.path)) return inst.path
        } catch (e) { console.error('[IDELYRIC3] @ffmpeg-installer/ffmpeg tidak tersedia:', e.message) }
        try {
            const staticBin = require('ffmpeg-static')
            if (staticBin && fs.existsSync(staticBin)) return staticBin
        } catch (e) { console.error('[IDELYRIC3] ffmpeg-static tidak tersedia:', e.message) }
        return 'ffmpeg'
    })()
    const DEFAULT_FPS = 60
    const W = 720
    const H = 1280
    const MIN_SEC = 6
    const MAX_SEC = 60
    const FONT_BASE = 'https://cdn.jsdelivr.net/npm/@fontsource'

    const AUDIO_APIS = [
        'https://api.siputzx.my.id/api/d/ytmp3?url={url}',
        'https://api.ryzumi.vip/api/downloader/ytmp3?url={url}',
        'https://api.nekolabs.web.id/downloader/youtube/v1?url={url}&format=mp3',
        'https://api.vreden.my.id/api/v1/download/youtube/audio?url={url}&quality=128'
    ]

    const PIPED_HOSTS = ['https://pipedapi.kavin.rocks', 'https://api.piped.private.coffee']
    const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36'

    const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
    const mix = (a, b, t) => a + (b - a) * t
    const smooth = t => t * t * (3 - 2 * t)
    const smoother = t => t * t * t * (t * (t * 6 - 15) + 10)

    const hashStr = s => {
        let h = 2166136261
        for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
        return h >>> 0
    }

    const makeRng = seed => {
        let s = seed | 0
        return () => {
            s = (s + 0x6d2b79f5) | 0
            let t = Math.imul(s ^ (s >>> 15), 1 | s)
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296
        }
    }

    const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
    const rgba = (c, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`

    const fmtClock = sec => {
        const s = Math.max(0, Math.round(Number.isFinite(sec) ? sec : 0))
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
    }

    const parseClock = token => {
        if (typeof token !== 'string' || token.length > 16) return null
        let match = /^(\d{1,3}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(token)
        if (match) {
            const mins = Number(match[1])
            const secs = Number(match[2])
            if (secs >= 60) return null
            const val = mins * 60 + secs + (match[3] ? Number('0.' + match[3]) : 0)
            return Number.isFinite(val) ? val : null
        }
        match = /^(\d{1,4})(?:[.,](\d{1,3}))?s$/i.exec(token)
        if (match) {
            const val = Number(match[1]) + (match[2] ? Number('0.' + match[2]) : 0)
            return Number.isFinite(val) ? val : null
        }
        return null
    }

    const sanitizeInput = s =>
        String(s || '')
            .normalize('NFKC')
            .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\ufeff]/g, '')
            .trim()

    const normText = s =>
        sanitizeInput(s)
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9 ]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()

    const parseThemeToken = token => {
        const low = String(token || '').toLowerCase().replace(/^--?/, '')
        if (['putih', 'white', 'light', 'terang'].includes(low)) return 'light'
        if (['hitam', 'black', 'dark', 'gelap'].includes(low)) return 'dark'
        return null
    }

    const parseFpsToken = token => {
        const m = /^(?:--?)?(60|120)(?:fps)?$/i.exec(String(token || ''))
        return m ? Number(m[1]) : null
    }

    const parseArgs = raw => {
        const cleaned = sanitizeInput(raw)
        const tokens = cleaned.split(/\s+/).filter(Boolean)
        let theme = 'dark'
        let fps = DEFAULT_FPS

        const popTrailingOptions = () => {
            let changed = true
            while (changed && tokens.length) {
                changed = false
                const tVal = parseThemeToken(tokens[tokens.length - 1])
                if (tVal) {
                    theme = tVal
                    tokens.pop()
                    changed = true
                    continue
                }
                const fVal = parseFpsToken(tokens[tokens.length - 1])
                if (fVal) {
                    fps = fVal
                    tokens.pop()
                    changed = true
                }
            }
        }

        const shiftLeadingOptions = () => {
            let changed = true
            while (changed && tokens.length > 1) {
                changed = false
                const tVal = parseThemeToken(tokens[0])
                if (tVal) {
                    theme = tVal
                    tokens.shift()
                    changed = true
                    continue
                }
                const fVal = parseFpsToken(tokens[0])
                if (fVal) {
                    fps = fVal
                    tokens.shift()
                    changed = true
                }
            }
        }

        popTrailingOptions()
        shiftLeadingOptions()

        const times = []
        while (tokens.length && times.length < 2) {
            const t = parseClock(tokens[tokens.length - 1])
            if (t === null) break
            times.unshift(t)
            tokens.pop()
        }

        popTrailingOptions()

        const text = tokens.join(' ').trim()
        const split = text.split(/\s+[-|]\s+/)
        return {
            query: text.replace(/\s+[-|]\s+/g, ' '),
            track: split.length > 1 ? split[0].trim() : '',
            artist: split.length > 1 ? split.slice(1).join(' ').trim() : '',
            start: times.length ? times[0] : null,
            end: times.length > 1 ? times[1] : null,
            theme,
            fps
        }
    }

    async function grab(url, ms = 15000, init = {}) {
        const res = await fetch(url, {
            ...init,
            signal: AbortSignal.timeout(ms),
            headers: { 'User-Agent': UA, ...(init.headers || {}) }
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return Buffer.from(await res.arrayBuffer())
    }

    const grabJson = async (url, ms, init) => JSON.parse((await grab(url, ms, init)).toString('utf8'))

    const react = async (bot, chat, key, text) => {
        try {
            await bot.sendMessage(chat, { react: { text, key } })
        } catch {}
    }

    const enc = encodeURIComponent

    function parseLrc(raw) {
        const rows = []
        const stampRe = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g
        for (const line of String(raw || '').split(/\r?\n/)) {
            const stamps = [...line.matchAll(stampRe)]
            if (!stamps.length) continue
            let body = line.replace(stampRe, '').trim()
            let words = null
            if (/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/.test(body)) {
                const segs = []
                const re = /<(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)>([^<]*)/g
                let hit
                while ((hit = re.exec(body))) {
                    segs.push({ t: Number(hit[1]) * 60 + parseFloat(hit[2].replace(':', '.')), text: hit[3] })
                }
                if (segs.length) {
                    words = []
                    segs.forEach((seg, i) => {
                        const parts = seg.text.split(/\s+/).filter(Boolean)
                        const span = (i + 1 < segs.length ? segs[i + 1].t : seg.t + 0.5) - seg.t
                        parts.forEach((p, k) => words.push({ w: p, t: seg.t + span * (k / parts.length) }))
                    })
                }
                body = body.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
            }
            for (const s of stamps) {
                rows.push({ time: Number(s[1]) * 60 + parseFloat(s[2].replace(':', '.')), text: body, words })
            }
        }
        return rows.sort((a, b) => a.time - b.time)
    }

    function scoreItem(item, args) {
        const qn = normText(args.query)
        const name = item.trackName || item.name || ''
        const tn = normText(name)
        const full = normText(`${name} ${item.artistName || ''}`)
        const flaw = /\b(remix|live|cover|karaoke|instrumental|sped|slowed|acoustic|nightcore)\b/
        let s = 0
        if (args.track) {
            const wanted = normText(args.track)
            if (tn === wanted) s += 100
            else if (tn.includes(wanted)) s += 60
        } else if (tn === qn) s += 100
        else if (full === qn) s += 95
        else if (full.includes(qn)) s += 60
        const qt = qn.split(' ').filter(Boolean)
        const have = full.split(' ')
        s += 50 * (qt.filter(w => have.includes(w)).length / Math.max(1, qt.length))
        if (args.artist) {
            const an = normText(item.artistName)
            const aq = normText(args.artist)
            if (an && (an.includes(aq) || aq.includes(an))) s += 40
        }
        const d = Number(item.duration) || 0
        if (d && (d < 60 || d > 600)) s -= 20
        if (flaw.test(tn) && !flaw.test(qn)) s -= 25
        return s
    }

    async function fromLrclib(args) {
        const urls = []
        if (args.track) urls.push(`https://lrclib.net/api/search?track_name=${enc(args.track)}${args.artist ? `&artist_name=${enc(args.artist)}` : ''}`)
        urls.push(`https://lrclib.net/api/search?q=${enc(args.query)}`)
        let best = null
        for (const url of urls) {
            let list = null
            try {
                list = await grabJson(url, 15000, { headers: { 'Lrclib-Client': 'IdeLyric3 (whatsapp bot)' } })
            } catch {
                continue
            }
            if (!Array.isArray(list)) continue
            list.forEach((it, idx) => {
                if (!it.syncedLyrics || it.instrumental) return
                const sc = scoreItem(it, args) - idx * 0.4
                if (!best || sc > best.sc) best = { sc, it }
            })
            if (best) break
        }
        if (!best) return null
        const it = best.it
        return {
            source: 'lrclib',
            track: it.trackName || it.name,
            artist: it.artistName || '',
            album: it.albumName || '',
            duration: Number(it.duration) || 0,
            rows: parseLrc(it.syncedLyrics)
        }
    }

    async function fromNetease(args) {
        const head = { headers: { Referer: 'https://music.163.com/' } }
        const found = await grabJson(
            `https://music.163.com/api/search/get/web?csrf_token=hlpretag=&hlposttag=&s=${enc(args.query)}&type=1&offset=0&total=true&limit=8`,
            15000,
            head
        )
        const songs = found?.result?.songs || []
        let best = null
        songs.forEach((s, idx) => {
            const item = { trackName: s.name, artistName: (s.artists || []).map(a => a.name).join(' '), duration: (s.duration || 0) / 1000 }
            const sc = scoreItem(item, args) - idx * 0.4
            if (!best || sc > best.sc) best = { sc, s, item }
        })
        if (!best) return null
        const lyric = await grabJson(`https://music.163.com/api/song/lyric?id=${best.s.id}&lv=1&kv=1&tv=-1`, 15000, head)
        const rows = parseLrc(lyric?.lrc?.lyric)
        if (rows.length < 3) return null
        return {
            source: 'netease',
            track: best.item.trackName,
            artist: best.item.artistName,
            album: best.s.album?.name || '',
            duration: best.item.duration,
            rows
        }
    }

    async function findLyrics(args) {
        let found = null
        try {
            found = await fromLrclib(args)
        } catch {}
        if (found && found.rows.length >= 3) return found
        try {
            found = await fromNetease(args)
        } catch {}
        return found && found.rows.length >= 3 ? found : null
    }

    function selectLines(rows, start, end) {
        const out = []
        rows.forEach((r, i) => {
            const text = r.text.replace(/[♪♫♬]+/g, '').trim()
            if (!text || /^\[[^\]]*\]$/.test(text)) return
            const next = rows.slice(i + 1).find(x => x.time > r.time + 0.05)
            const stop = next ? next.time : r.time + 5
            if (r.time < start - 0.8 || r.time >= end - 0.5) return
            const t0 = Math.max(r.time, start + 0.1)
            const t1 = Math.min(stop, r.time + 9, end - 0.3)
            if (t1 - t0 < 0.55) return
            out.push({
                time: t0 - start,
                end: t1 - start,
                text,
                words: r.words && r.time >= start ? r.words.map(w => ({ w: w.w, t: w.t - start })) : null
            })
        })
        return out
    }

    async function ytSearch(query) {
        const html = (
            await grab(`https://www.youtube.com/results?search_query=${enc(query)}&sp=EgIQAQ%253D%253D`, 15000, {
                headers: { 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'CONSENT=YES+1; SOCS=CAI' }
            })
        ).toString('utf8')
        const hit = /var ytInitialData = (\{.*?\});<\/script>/s.exec(html)
        if (!hit) throw new Error('youtube search')
        const data = JSON.parse(hit[1])
        const out = []
        const seen = new Set()
        const walk = n => {
            if (!n || typeof n !== 'object') return
            const v = n.videoRenderer
            if (v && v.videoId && !seen.has(v.videoId)) {
                seen.add(v.videoId)
                const len = v.lengthText?.simpleText
                out.push({
                    id: v.videoId,
                    title: (v.title?.runs || []).map(r => r.text).join(''),
                    channel: v.ownerText?.runs?.[0]?.text || '',
                    seconds: len ? len.split(':').reduce((a, b) => a * 60 + Number(b), 0) : 0
                })
            }
            for (const k in n) walk(n[k])
        }
        walk(data)
        return out
    }

    async function pipedSearch(query) {
        for (const host of PIPED_HOSTS) {
            try {
                const data = await grabJson(`${host}/search?q=${enc(query)}&filter=music_songs`, 12000)
                const items = (data.items || [])
                    .filter(i => i.url && i.url.includes('v='))
                    .map(i => ({ id: i.url.split('v=')[1], title: i.title || '', channel: i.uploaderName || '', seconds: i.duration || 0 }))
                if (items.length) return items
            } catch {}
        }
        return []
    }

    function pickVideos(list, info) {
        const bad = /\b(live|cover|remix|karaoke|slowed|sped|reverb|nightcore|8d|instrumental|acoustic|reaction|tutorial|lesson)\b/i
        const want = normText(info.track)
        const who = normText(info.artist).split(' ')[0] || ''
        return list
            .slice(0, 14)
            .filter(v => v.id && /^[A-Za-z0-9_-]{6,16}$/.test(v.id))
            .map(v => {
                const tt = normText(`${v.title} ${v.channel}`)
                let s = 0
                if (want && tt.includes(want)) s += 30
                if (who && tt.includes(who)) s += 20
                if (/topic$/i.test(v.channel)) s += 12
                if (/audio/i.test(v.title)) s += 6
                if (bad.test(v.title) && !bad.test(info.track)) s -= 30
                if (info.duration && v.seconds) {
                    const d = Math.abs(v.seconds - info.duration)
                    s += d <= 2 ? 40 : d <= 5 ? 22 : d <= 12 ? 4 : -25
                }
                if (v.seconds > 900) s -= 40
                return { s, v }
            })
            .sort((a, b) => b.s - a.s)
            .map(x => x.v)
    }

    function collectUrls(node, key = '', out = []) {
        if (typeof node === 'string') {
            if (/^https?:\/\//i.test(node)) out.push({ url: node, key })
        } else if (node && typeof node === 'object') {
            for (const k of Object.keys(node)) collectUrls(node[k], k, out)
        }
        return out
    }

    const rankUrl = u => {
        const k = u.key.toLowerCase()
        let s = 0
        if (/(^|_)(dl|download|downloadurl|audio|mp3|link|stream)/.test(k)) s += 5
        if (/thumb|image|cover|poster|avatar|icon/.test(k)) s -= 9
        if (/\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(u.url)) s -= 9
        if (/\.(mp3|m4a|webm|opus|aac)(\?|$)/i.test(u.url)) s += 4
        return s
    }

    async function saveBuffer(buf, dir, ext = 'bin') {
        if (!buf || buf.length < 40000) throw new Error('audio terlalu kecil')
        if (buf.length > 80 * 1024 * 1024) throw new Error('audio terlalu besar')
        const safeExt = ext.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin'
        const file = path.join(dir, `audio-${Date.now()}.${safeExt}`)
        fs.writeFileSync(file, buf)
        return file
    }

    function probeAudio(file) {
        const r = spawnSync(FFMPEG_BIN, ['-hide_banner', '-i', file], { encoding: 'utf8', timeout: 30000 })
        const text = `${r.stderr || ''}`
        if (!/Audio:/.test(text)) return 0
        const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text)
        return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0
    }

    function ytBinary() {
        const roots = [process.cwd()]
        let here = __dirname // adaptasi Furina CJS: padanan import.meta.url
        for (let i = 0; i < 4; i++) {
            roots.push(here)
            here = path.dirname(here)
        }
        const file = roots.map(r => path.join(r, 'bin', 'yt-dlp')).find(f => fs.existsSync(f))
        if (!file) throw new Error(`bin/yt-dlp tidak ketemu di ${process.cwd()}`)
        return file
    }

    function capture(cmd, args, ms) {
        return new Promise((resolve, reject) => {
            const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
            let out = ''
            let err = ''
            const timer = setTimeout(() => {
                p.kill('SIGKILL')
                reject(new Error('yt-dlp timeout'))
            }, ms)
            p.stdout.on('data', d => (out += d))
            p.stderr.on('data', d => (err = (err + d).slice(-4000)))
            p.on('error', e => {
                clearTimeout(timer)
                reject(e)
            })
            p.on('close', code => {
                clearTimeout(timer)
                if (code === 0) return resolve(out)
                const line = err.split('\n').filter(l => l.startsWith('ERROR')).pop() || err.trim().split('\n').pop()
                reject(new Error(String(line || `yt-dlp exit ${code}`).replace(/^ERROR:\s*(\[[^\]]+\]\s*[\w-]+:\s*)?/, '')))
            })
        })
    }

    async function ytRunner() {
        if (handler.ytdlp && fs.existsSync(handler.ytdlp.file)) return handler.ytdlp
        const file = ytBinary()
        try {
            fs.chmodSync(file, 0o755)
        } catch {}
        let last = ''
        for (const [cmd, pre] of [[file, []], ['python3', [file]], ['python', [file]]]) {
            try {
                const version = (await capture(cmd, [...pre, '--version'], 60000)).trim()
                const base = [...pre]
                if (version >= '2025.11.12') base.push('--js-runtimes', `${process.versions.bun ? 'bun' : 'node'}:${process.execPath}`)
                const cookies = path.join(path.dirname(file), 'cookies.txt')
                if (fs.existsSync(cookies)) base.push('--cookies', cookies)
                return (handler.ytdlp = { file, cmd, base })
            } catch (e) {
                last = e.message
            }
        }
        throw new Error(`bin/yt-dlp tidak bisa dijalankan: ${last}`)
    }

    async function audioViaYtDlp(id, dir) {
        const yt = await ytRunner()
        const prefix = `yt-${id}.`
        await capture(
            yt.cmd,
            [...yt.base, '-f', 'bestaudio[ext=m4a]/bestaudio/best', '--no-playlist', '--no-part', '--max-filesize', '60M', '-o', path.join(dir, `${prefix}%(ext)s`), `https://www.youtube.com/watch?v=${id}`],
            150000
        )
        const file = fs.readdirSync(dir).find(f => f.startsWith(prefix))
        if (!file) throw new Error('yt-dlp tidak menghasilkan file')
        return path.join(dir, file)
    }

    async function ytDlpSearch(query) {
        const yt = await ytRunner()
        const json = JSON.parse(await capture(yt.cmd, [...yt.base, '--flat-playlist', '-J', `ytsearch8:${query}`], 60000))
        return (json.entries || []).map(v => ({ id: v.id, title: v.title || '', channel: v.channel || v.uploader || '', seconds: v.duration || 0 }))
    }

    async function audioViaLib(id, dir) {
        let mod = null
        for (const name of ['@distube/ytdl-core', 'ytdl-core']) {
            mod = await import(name).catch(() => null)
            if (mod) break
        }
        const ytdl = mod?.default || mod
        if (!ytdl?.getInfo) throw new Error('ytdl lib tidak ada')
        const url = `https://www.youtube.com/watch?v=${id}`
        const info = await ytdl.getInfo(url)
        const format = ytdl.chooseFormat(info.formats, { quality: 'highestaudio', filter: 'audioonly' })
        const file = path.join(dir, `ytdl-${Date.now()}.${format.container || 'webm'}`)
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('ytdl timeout')), 120000)
            const stream = ytdl.downloadFromInfo(info, { format })
            const sink = fs.createWriteStream(file)
            stream.on('error', reject)
            sink.on('error', reject)
            sink.on('finish', () => {
                clearTimeout(timer)
                resolve()
            })
            stream.pipe(sink)
        })
        return file
    }

    async function audioViaPiped(id, dir) {
        for (const host of PIPED_HOSTS) {
            try {
                const data = await grabJson(`${host}/streams/${id}`, 15000)
                const list = (data.audioStreams || []).filter(s => s.url).sort((a, b) => Math.abs((a.bitrate || 0) - 128000) - Math.abs((b.bitrate || 0) - 128000))
                if (!list.length) continue
                const buf = await grab(list[0].url, 90000)
                return await saveBuffer(buf, dir, /mp4|m4a/.test(list[0].mimeType || '') ? 'm4a' : 'webm')
            } catch {}
        }
        throw new Error('piped gagal')
    }

    async function audioViaApis(id, dir) {
        const url = `https://www.youtube.com/watch?v=${id}`
        for (const tpl of AUDIO_APIS) {
            try {
                const json = await grabJson(tpl.replace('{url}', enc(url)).replace('{id}', id), 40000)
                const cands = collectUrls(json).sort((a, b) => rankUrl(b) - rankUrl(a))
                for (const c of cands.slice(0, 3)) {
                    if (rankUrl(c) < -3) continue
                    try {
                        const file = await saveBuffer(await grab(c.url, 90000), dir, 'mp3')
                        if (probeAudio(file) > 20) return file
                    } catch {}
                }
            } catch {}
        }
        throw new Error('api audio gagal')
    }

    // Adaptasi Furina: jalur audio bawaan Furina (lib/play_service.js, provider
    // Codeku + fallback lama) dicoba lebih dulu supaya audio ketemu di server
    // Furina. Seluruh jalur asli di bawah tetap dipertahankan sebagai fallback.
    async function audioViaFurina(id, dir) {
        const playService = require('./play_service')
        const dl = await playService.downloadAudio(`https://www.youtube.com/watch?v=${id}`, { quality: '128' })
        if (!dl || !Buffer.isBuffer(dl.buffer)) throw new Error('audio Furina tidak mengembalikan buffer')
        return await saveBuffer(dl.buffer, dir, 'mp3')
    }

    async function findAudio(info, dir) {
        const q = `${info.artist} ${info.track}`.trim()
        let list = []
        let ytError = ''
        try {
            list = await ytDlpSearch(`${q} audio`)
        } catch (e) {
            ytError = e.message
        }
        if (!list.length) {
            try {
                list = await ytSearch(`${q} audio`)
            } catch {}
        }
        if (!list.length) list = await pipedSearch(q)
        const errors = []
        for (const v of pickVideos(list, info).slice(0, 3)) {
            for (const fn of [audioViaFurina, audioViaYtDlp, audioViaLib, audioViaPiped, audioViaApis]) {
                try {
                    const file = await fn(v.id, dir)
                    const dur = probeAudio(file)
                    if (dur > 20) return { file, duration: dur, video: v }
                    errors.push('file audio tidak valid')
                } catch (e) {
                    if (fn === audioViaYtDlp) ytError = e.message
                    errors.push(e.message)
                    console.error(`[IDELYRIC3] ${fn.name} ${v.id}:`, e.message)
                }
            }
        }
        throw new Error(ytError || errors.slice(-2).join(' | ') || 'lagu tidak ketemu')
    }

    async function quotedAudio(m, dir) {
        const q = m.quoted
        const mime = q?.mimetype || q?.msg?.mimetype || ''
        if (!q || !/^(audio|video)\//.test(mime) || typeof q.download !== 'function') return null
        const buf = await q.download()
        const ext = /mpeg/.test(mime) ? 'mp3' : /ogg/.test(mime) ? 'ogg' : /mp4/.test(mime) ? 'mp4' : /webm/.test(mime) ? 'webm' : 'bin'
        const file = await saveBuffer(Buffer.from(buf), dir, ext)
        const duration = probeAudio(file)
        return duration > 1 ? { file, duration } : null
    }

    const ADLIB = new Set(['oh', 'ooh', 'ohh', 'ooo', 'oooh', 'yeah', 'yea', 'hey', 'la', 'na', 'nah', 'uh', 'uhh', 'ah', 'aah', 'ahh', 'mm', 'mmm', 'mmmm', 'hmm', 'woah', 'whoa', 'ay', 'ayy', 'yo', 'ha', 'eh', 'huh', 'woo', 'doo', 'da', 'du'])
    const RUST_KW = new Set(['fn', 'let', 'mut', 'pub', 'use', 'mod', 'struct', 'enum', 'impl', 'trait', 'match', 'if', 'else', 'while', 'for', 'in', 'loop', 'return', 'async', 'await', 'move', 'ref', 'self', 'Self', 'super', 'crate', 'type', 'where', 'true', 'false', 'as', 'break', 'continue'])
    const CTRL_IF = new Set(['if', 'when', 'whenever', 'once', 'unless', 'since', 'because', 'cause', 'jika', 'bila', 'kalau'])
    const CTRL_WHILE = new Set(['while', 'until', 'till', 'during', 'selama', 'hingga'])

    const GHOST_HINTS = [
        'still vivid',
        'only in my mind',
        'never forgot you',
        'somewhere quiet',
        'hard to let go',
        'still here',
        'echoes remain',
        'unresolved memory'
    ]

    const POPUP_DECOYS = [
        ['move_on()', 'deprecated'],
        ['let_go()', 'unreachable'],
        ['forget_all()', 'never_called'],
        ['stay_here()', 'deprecated']
    ]

    const cleanId = s =>
        s
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '')

    const capitalize = s => (s ? s[0].toUpperCase() + s.slice(1) : s)

    function prepWords(text) {
        const out = []
        for (const part of text.replace(/[()\[\]{}"“”]/g, ' ').split(/\s+/).filter(Boolean)) {
            const id = cleanId(part)
            if (!id) continue
            const raw = part.replace(/[’`]/g, "'").replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, '').toLowerCase() || id
            const safe = /^\d/.test(id) ? `_${id}` : id
            out.push({ raw, id: safe, Id: capitalize(safe) })
        }
        return out
    }

    function expandRust(tpl, ws) {
        const n = ws.length
        const lines = [{ ind: 0, tokens: [] }]
        let ind = 0
        const cur = () => lines[lines.length - 1]
        for (const part of tpl.split(' ')) {
            if (!part) continue
            if (part === 'NL') {
                lines.push({ ind, tokens: [] })
                continue
            }
            if (part === '>' || part === '<') {
                ind += part === '>' ? 1 : -1
                cur().ind = ind
                continue
            }
            if (part === '_') {
                cur().tokens.push({ text: ' ', role: 'sp' })
                continue
            }
            const colon = part.indexOf(':')
            const role = part.slice(0, colon)
            let body = part.slice(colon + 1)
            let wi
            const at = /@(\d+)(?:\.\.(\d+))?$/.exec(body)
            if (at) {
                wi = at[2] !== undefined ? [Number(at[1]), Number(at[2])] : Number(at[1])
                body = body.slice(0, at.index)
            }
            const ph = /^\{(["=^]?)(\d+)(?:(\.\.)(\d*))?(\^?)\}$/.exec(body)
            if (!ph) {
                cur().tokens.push({ text: body, role, wi, parts: typeof wi === 'number' ? [{ w: wi, n: body.length }] : undefined })
                continue
            }
            const a = Number(ph[2])
            const b = ph[3] ? (ph[4] ? Number(ph[4]) : n - 1) : a
            if (a > n - 1 || b > n - 1 || b < a) throw new Error(`template ${tpl} n=${n}`)
            const range = a === b ? a : [a, b]
            const slice = ws.slice(a, b + 1)
            let text
            let parts
            if (ph[1] === '"') {
                const pieces = slice.map(w => w.id)
                const joined = pieces.join('_')
                text = `"${joined}"`
                parts = pieces.map((p, k) => ({
                    w: a + k,
                    n: p.length + (k < pieces.length - 1 ? 1 : 0) + (k === 0 ? 1 : 0) + (k === pieces.length - 1 ? 1 : 0)
                }))
            } else if (ph[1] === '=') {
                const joined = slice.map(w => w.raw).join(' ')
                text = joined
                parts = slice.map((w, k) => ({ w: a + k, n: w.raw.length + (k < slice.length - 1 ? 1 : 0) }))
            } else if (a === b) {
                text = ph[5] ? slice[0].Id : slice[0].id
                parts = [{ w: a, n: text.length }]
            } else {
                const pieces = slice.map(w => w.id)
                text = pieces.join('_')
                parts = pieces.map((p, k) => ({ w: a + k, n: p.length + (k < pieces.length - 1 ? 1 : 0) }))
            }
            cur().tokens.push({ text, role, wi: range, parts })
        }
        return lines
    }

    const RUST_STATEMENTS = [
        [1, 1, 'fn:{0} pun:( pun:) pun:;'],
        [1, 1, 'kw:let _ var:{0} _ pun:= _ var:{0} pun:;'],
        [1, 1, 'pun:. fn:{0} pun:( pun:) pun:;'],
        [2, 2, 'kw:let _ var:{0} _ pun:= _ fn:{1} pun:( pun:) pun:;'],
        [2, 2, 'var:{0} pun:. fn:{1} pun:( pun:) pun:;'],
        [2, 2, 'fn:{0} pun:( NL > var:{1} pun:) pun:;'],
        [2, 2, 'pun:. fn:{0} pun:( NL > err:{"1} pun:) pun:;'],
        [3, 3, 'var:{0} pun:. fn:{1} pun:( NL > var:{2} pun:) pun:;'],
        [3, 3, 'fn:{0} pun:( var:{1} pun:) NL > pun:. fn:{2} pun:( pun:) pun:;'],
        [3, 3, 'kw:let _ var:{0} _ pun:= _ var:{1} pun:. fn:{2} pun:( pun:) pun:;'],
        [3, 3, 'pun:. fn:{0} pun:( NL > var:{1} pun:. err:{2} pun:) pun:;'],
        [4, 4, 'fn:{0} pun:( var:{1} pun:) NL > pun:. fn:{2} pun:( NL > err:{"3} pun:) pun:;'],
        [4, 4, 'var:{0} pun:. fn:{1} pun:( NL > var:{2} pun:. err:{3} pun:) pun:;'],
        [4, 99, 'fn:{0..1} pun:( NL > var:{2..} pun:) pun:;'],
        [5, 99, 'var:{0} pun:. fn:{1..2} pun:( NL > var:{3..} pun:) pun:;'],
        [5, 99, 'fn:{0..1} pun:( var:{2} pun:) NL > pun:. fn:{3} pun:( NL > err:{"4..} pun:) pun:;'],
        [6, 99, 'var:{0..1} pun:. fn:{2..3} pun:( NL > var:{4} pun:. err:{5..} pun:) pun:;']
    ]

    function compileRustUnits(lines, seed) {
        const rnd = makeRng(seed)
        const units = []
        const seen = new Set()
        let lastTpl = ''

        lines.forEach((L, i) => {
            const words = prepWords(L.text)
            if (!words.length) return
            const isLast = i === lines.length - 1
            const gap = i ? L.time - lines[i - 1].end : 99
            const key = words.map(w => w.id).join(' ')
            const dup = seen.has(key)
            seen.add(key)
            const adlib = words.every(w => ADLIB.has(w.id)) || /^\(.*\)$/.test(L.text.trim())

            let tpl
            let kind = 'stmt'
            if (isLast && words.length >= 1) {
                tpl = 'err:Err pun:( err:{"0..} pun:)'
                kind = 'err'
            } else if (adlib || (dup && rnd() < 0.55)) {
                tpl = 'cm:// _ cmt:{=0..}'
                kind = 'cmt'
            } else if (words.length >= 2 && (CTRL_IF.has(words[0].id) || CTRL_WHILE.has(words[0].id))) {
                tpl = words.length === 2
                    ? 'var:{0} pun:. fn:{1} pun:( pun:)'
                    : 'var:{0} pun:. fn:{1} pun:( NL > err:{"2..} pun:) pun:;'
            } else {
                const pool = RUST_STATEMENTS.filter(s => words.length >= s[0] && words.length <= s[1] && s[2] !== lastTpl)
                const list = pool.length ? pool : RUST_STATEMENTS.filter(s => words.length >= s[0] && words.length <= s[1])
                tpl = list[Math.floor(rnd() * list.length)][2]
            }
            lastTpl = tpl

            const body = expandRust(tpl, words).map(l => ({ ind: 1 + l.ind, tokens: l.tokens }))

            body.forEach((line, li) => {
                line.tokens.forEach(tok => {
                    if (tok.role === 'err' && tok.text !== 'Err') tok.sq = true
                    if (tok.role === 'fn' && tok.text.length >= 5 && rnd() < 0.35) tok.sq = true
                    if (tok.role === 'var' && RUST_KW.has(tok.text)) tok.err = true
                    if (tok.role === 'fn' && tok.text.length >= 5 && !isLast && rnd() < 0.32) {
                        const decoy = POPUP_DECOYS[Math.floor(rnd() * POPUP_DECOYS.length)]
                        tok.pop = [
                            { label: tok.text, detail: rnd() < 0.5 ? 'Option<Memory>' : 'Dream<Us>', selected: true },
                            { label: decoy[0], detail: decoy[1], selected: false }
                        ]
                    }
                })
                if (li === body.length - 1 && (isLast || (kind !== 'cmt' && gap > 1.2) || rnd() < 0.28)) {
                    line.ghost = GHOST_HINTS[(i + Math.floor(rnd() * GHOST_HINTS.length)) % GHOST_HINTS.length]
                }
            })

            units.push({
                time: L.time,
                end: L.end,
                given: L.words,
                words,
                lines: body,
                kind,
                fresh: !units.length || gap > 1.6
            })
        })

        return { units }
    }

    function nameParts(track, artist) {
        const tw = prepWords(track).slice(0, 4)
        const aw = prepWords(artist).slice(0, 2)
        const slug = tw.length ? tw.map(w => w.id).join('_') : 'about_you'
        const artistSlug = aw.length ? aw.map(w => w.id).join('') : 'memories'
        const typeA = tw[0]?.Id || 'Memory'
        const typeB = tw[1]?.Id || 'Echo'
        return { fn: slug, file: `${slug}.rs`, slug, artistSlug, typeA, typeB }
    }

    function buildRustDoc(parts, meta) {
        const lines = []
        lines.push({
            ind: 0,
            unit: -1,
            tokens: [
                { text: 'use', role: 'kw' },
                { text: ' ', role: 'sp' },
                { text: 'memory::', role: 'pun' },
                { text: '{', role: 'pun' },
                { text: meta.typeA, role: 'ty' },
                { text: ', ', role: 'pun' },
                { text: meta.typeB, role: 'ty' },
                { text: '};', role: 'pun' }
            ]
        })
        lines.push({
            ind: 0,
            unit: -1,
            tokens: [{ text: '// status: forgetting -> failed', role: 'cmt' }]
        })
        lines.push({
            ind: 0,
            unit: -1,
            tokens: [
                { text: 'async fn', role: 'kw' },
                { text: ' ', role: 'sp' },
                { text: meta.fn, role: 'fn' },
                { text: '() -> ', role: 'pun' },
                { text: 'Result', role: 'ty' },
                { text: '<(), ', role: 'pun' },
                { text: 'Memory', role: 'ty' },
                { text: '> {', role: 'pun' }
            ]
        })

        parts.units.forEach((u, ui) => {
            u.lines.forEach(l => lines.push({ ind: l.ind, tokens: l.tokens, unit: ui, ghost: l.ghost || null }))
        })

        lines.push({
            ind: 0,
            unit: -2,
            closer: true,
            tokens: [{ text: '}', role: 'pun' }]
        })

        lines.forEach(line => {
            let col = 0
            line.tokens.forEach(tok => {
                tok.c0 = col
                col += tok.text.length
                tok.c1 = col
            })
            line.text = line.tokens.map(t => t.text).join('')
            line.runs = []
            line.tokens.forEach(tok => {
                if (tok.role === 'sp') return
                const last = line.runs[line.runs.length - 1]
                if (last && last.role === tok.role && last.c0 + last.text.length === tok.c0) last.text += tok.text
                else line.runs.push({ c0: tok.c0, text: tok.text, role: tok.role })
            })
        })
        return lines
    }

    const INDENT = 4
    const sylCount = s => Math.max(1, (s.match(/[aeiouy]+/g) || []).length)

    function wordWindows(u) {
        const n = u.words.length
        if (u.given && u.given.length === n) {
            return u.given.map((g, i) => ({
                a: g.t,
                b: i + 1 < n ? Math.max(g.t + 0.08, u.given[i + 1].t) : Math.min(u.end, g.t + 1.1)
            }))
        }
        const weights = u.words.map((w, i) => (sylCount(w.raw) + 0.07 * w.raw.length) * (i === n - 1 ? 1.4 : 1))
        const total = weights.reduce((x, y) => x + y, 0)
        const syl = u.words.reduce((s, w) => s + sylCount(w.raw), 0)
        const span = clamp(u.end - u.time - 0.15, 0.4, Math.max(1.2, syl * 0.55 + 0.6))
        let acc = 0
        return weights.map(w => {
            const a = u.time + (acc / total) * span
            acc += w
            return { a, b: u.time + (acc / total) * span }
        })
    }

    function upperBound(arr, t) {
        let lo = 0
        let hi = arr.length - 1
        let idx = -1
        while (lo <= hi) {
            const mid = (lo + hi) >> 1
            if (arr[mid] <= t) {
                idx = mid
                lo = mid + 1
            } else hi = mid - 1
        }
        return idx
    }

    function buildTimeline(doc, units, dur) {
        const wins = units.map(wordWindows)
        const ev = []
        doc.forEach((line, li) => {
            line.li = li
            line.x0 = line.ind * INDENT
            line.times = new Array(line.text.length).fill(0)
            line.tokens.forEach(tok => {
                const base = ev.length
                for (let k = 0; k < tok.text.length; k++) ev.push({ li, line, tok, col: tok.c0 + k, unit: line.unit, t: 0, anch: false })
                if (line.unit >= 0 && tok.parts) {
                    let c = 0
                    tok.parts.forEach(pt => {
                        const win = wins[line.unit][pt.w]
                        if (!win) return
                        const step = clamp(((win.b - win.a) * 0.9) / pt.n, 0.018, 0.12)
                        for (let k = 0; k < pt.n && base + c < ev.length; k++, c++) {
                            ev[base + c].t = win.a + k * step
                            ev[base + c].anch = true
                        }
                    })
                }
            })
        })

        let prev = -Infinity
        ev.forEach(e => {
            if (e.anch) {
                e.t = Math.max(e.t, prev + 0.012)
                prev = e.t
            }
        })

        let lastAnchor = 0
        ev.forEach(e => {
            if (e.anch) lastAnchor = e.t
        })

        let i = 0
        while (i < ev.length) {
            const e = ev[i]
            if (e.anch || e.unit < 0) {
                i++
                continue
            }
            let j = i
            while (j + 1 < ev.length && !ev[j + 1].anch && ev[j + 1].unit === e.unit) j++
            const nextA = j + 1 < ev.length && ev[j + 1].anch && ev[j + 1].unit === e.unit ? ev[j + 1] : null
            if (nextA) {
                let tEnd = nextA.t - 0.03
                for (let q = j; q >= i; q--) {
                    ev[q].t = tEnd
                    tEnd -= 0.02
                }
            } else {
                const before = i > 0 && ev[i - 1].unit === e.unit ? ev[i - 1].t : units[e.unit].time
                for (let q = i; q <= j; q++) ev[q].t = before + 0.035 + (q - i) * 0.02
            }
            i = j + 1
        }

        const lastUnitEnd = units.length ? Math.max(...units.map(u => u.time + 0.3)) : 0
        let tailT = Math.max(lastAnchor + 0.35, Math.min(lastUnitEnd + 0.35, dur - 1.4))
        ev.forEach(e => {
            if (e.unit === -1) e.t = -9
            else if (e.unit === -2) {
                e.t = tailT
                tailT += 0.06
            }
        })

        prev = -Infinity
        ev.forEach(e => {
            e.t = Math.max(e.t, prev + 0.004)
            prev = e.t
            e.line.times[e.col] = e.t
        })

        doc.forEach(line => {
            line.tokens.forEach(tok => {
                tok.t0 = line.times[tok.c0]
                tok.t1 = line.times[tok.c1 - 1]
            })
            line.t0 = Math.min(...line.times)
            line.t1 = Math.max(...line.times)
            line.born = line.unit === -1 ? -10 : line.t0 - 0.14
        })
        for (let li = 1; li < doc.length; li++) doc[li].born = Math.max(doc[li].born, doc[li - 1].born)

        const gaps = []
        const unitEnd = new Array(units.length).fill(0)
        const unitStart = new Array(units.length).fill(Infinity)
        doc.forEach(line => {
            if (line.unit >= 0) {
                unitEnd[line.unit] = Math.max(unitEnd[line.unit], line.t1)
                unitStart[line.unit] = Math.min(unitStart[line.unit], line.born)
            }
        })
        for (let u = 0; u + 1 < units.length; u++) {
            const a = unitEnd[u] + 0.25
            const b = unitStart[u + 1] - 0.4
            if (b - a >= 0.9) gaps.push({ a, b })
        }

        return {
            doc,
            units,
            ev,
            evT: Float64Array.from(ev.map(e => e.t)),
            born: Float64Array.from(doc.map(l => l.born)),
            gaps,
            dur,
            firstBorn: doc.length > 3 ? doc[3].born : 0.6,
            lastT: ev.length ? ev[ev.length - 1].t : 0
        }
    }

    function caretAt(tl, t) {
        const { doc, ev, evT, born } = tl
        const idx = upperBound(evT, t)
        const b = Math.max(0, upperBound(born, t))
        if (idx < 0) return { li: Math.min(2, doc.length - 1), col: doc[Math.min(2, doc.length - 1)].text.length, last: -9 }
        const e = ev[idx]
        if (e.li >= b) return { li: e.li, col: e.col + 1, last: evT[idx] }
        return { li: b, col: 0, last: evT[idx] }
    }

    const typedCount = (line, t) => upperBound(line.times, t) + 1

    const FS = 38
    const LH = 64
    const MONO_FALLBACK = '"Roboto Mono", "DejaVu Sans Mono", "Liberation Mono", monospace'
    const UI_FALLBACK = '"Inter", "DejaVu Sans", "Liberation Sans", sans-serif'

    const FONT_SET = [
        ['IDEMono4', 'roboto-mono', 400, 'normal', 'RobotoMono-Regular'],
        ['IDEMono5', 'roboto-mono', 500, 'normal', 'RobotoMono-Medium'],
        ['IDEMono7', 'roboto-mono', 700, 'normal', 'RobotoMono-Bold'],
        ['IDEMonoI', 'roboto-mono', 400, 'italic', 'RobotoMono-Italic'],
        ['IDESans5', 'inter', 500, 'normal', null],
        ['IDESans7', 'inter', 700, 'normal', null]
    ]

    const F = {
        code: `700 ${FS}px "IDEMono7", ${MONO_FALLBACK}`,
        codeB: `700 ${FS}px "IDEMono7", ${MONO_FALLBACK}`,
        codeR: `400 ${FS}px "IDEMono4", ${MONO_FALLBACK}`,
        codeI: `italic 400 ${FS}px "IDEMonoI", ${MONO_FALLBACK}`,
        ui: `500 ${FS}px "IDESans5", ${UI_FALLBACK}`,
        uiB: `700 ${FS}px "IDESans7", ${UI_FALLBACK}`
    }

    const THEMES = {
        dark: {
            isLight: false,
            bgStops: ['#07090e', '#0b0e15', '#040508'],
            fadeBg: [4, 5, 8],
            blend: 'lighter',
            palette: {
                kw: '#c792ea',
                ty: '#73daca',
                fn: '#70b2ff',
                var: '#ffae66',
                str: '#82daee',
                err: '#ff667c',
                cm: '#5e6b86',
                cmt: '#5e6b86',
                pun: '#a9b1d6',
                sp: '#ffffff'
            },
            bandFill: [24, 32, 50],
            bandAlpha: 0.56,
            accentErr: [255, 95, 118],
            accentOk: [112, 178, 255],
            caretCore: [255, 255, 255],
            gutterDim: [62, 72, 94],
            gutterAct: [176, 190, 220],
            tabBg: [15, 19, 29],
            tabText: [235, 240, 255],
            tabDim: [120, 130, 152],
            crumbText: [112, 124, 150],
            divider: [30, 38, 56],
            ghostBg: [24, 30, 44],
            ghostBorder: [52, 64, 92],
            ghostText: [132, 146, 176],
            popBg: [16, 21, 33],
            popBorder: [48, 60, 88],
            popSel: [32, 46, 74],
            popText: [235, 240, 255],
            popDim: [120, 132, 158],
            popDet: [115, 218, 202],
            popDetDim: [90, 98, 122],
            termBg: [8, 10, 16],
            termBorder: [36, 44, 64],
            termText: [235, 240, 255],
            termDim: [92, 104, 130],
            termOut: [130, 145, 175],
            squiggle: [255, 78, 102],
            reflAlpha: 0.25,
            hotMix: [255, 255, 255]
        },
        light: {
            isLight: true,
            bgStops: ['#f8fafc', '#ffffff', '#f1f5f9'],
            fadeBg: [248, 250, 252],
            blend: 'source-over',
            palette: {
                kw: '#8839ef',
                ty: '#0f766e',
                fn: '#1d4ed8',
                var: '#c2410c',
                str: '#0369a1',
                err: '#dc2626',
                cm: '#64748b',
                cmt: '#64748b',
                pun: '#334155',
                sp: '#0f172a'
            },
            bandFill: [219, 234, 254],
            bandAlpha: 0.65,
            accentErr: [220, 38, 38],
            accentOk: [37, 99, 235],
            caretCore: [15, 23, 42],
            gutterDim: [148, 163, 184],
            gutterAct: [30, 41, 59],
            tabBg: [241, 245, 249],
            tabText: [15, 23, 42],
            tabDim: [100, 116, 139],
            crumbText: [100, 116, 139],
            divider: [203, 213, 225],
            ghostBg: [241, 245, 249],
            ghostBorder: [203, 213, 225],
            ghostText: [71, 85, 105],
            popBg: [255, 255, 255],
            popBorder: [203, 213, 225],
            popSel: [219, 234, 254],
            popText: [15, 23, 42],
            popDim: [100, 116, 139],
            popDet: [15, 118, 110],
            popDetDim: [148, 163, 184],
            termBg: [241, 245, 249],
            termBorder: [203, 213, 225],
            termText: [15, 23, 42],
            termDim: [100, 116, 139],
            termOut: [71, 85, 105],
            squiggle: [220, 38, 38],
            reflAlpha: 0.16,
            hotMix: [15, 23, 42]
        }
    }

    const fontUrls = ([, pkg, wt, style]) => [
        `${FONT_BASE}/${pkg}@5.0.8/files/${pkg}-latin-${wt}-${style}.woff`,
        `${FONT_BASE}/${pkg}/files/${pkg}-latin-${wt}-${style}.woff`,
        `https://fastly.jsdelivr.net/npm/@fontsource/${pkg}@5.0.8/files/${pkg}-latin-${wt}-${style}.woff`
    ]

    function loadFonts() {
        if (!handler.fontReady) {
            handler.fontReady = Promise.all(
                FONT_SET.map(async spec => {
                    for (const url of fontUrls(spec)) {
                        try {
                            const buf = await grab(url, 25000)
                            if (buf.length > 4000 && GlobalFonts.register(buf, spec[0])) return true
                        } catch {}
                    }
                    return false
                })
            )
        }
        return handler.fontReady
    }

    function boxesForGauss(sigma, n) {
        const ideal = Math.sqrt((12 * sigma * sigma) / n + 1)
        let wl = Math.floor(ideal)
        if (wl % 2 === 0) wl--
        const wu = wl + 2
        const m = Math.round((12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4))
        return Array.from({ length: n }, (_, i) => (i < m ? wl : wu))
    }

    function blurPass(src, dst, w, h, r, horiz, channels = 3) {
        const len = horiz ? w : h
        const outer = horiz ? h : w
        const stepI = horiz ? 4 : w * 4
        const stepO = horiz ? w * 4 : 4
        const inv = 1 / (2 * r + 1)
        for (let o = 0; o < outer; o++) {
            const base = o * stepO
            for (let ch = 0; ch < channels; ch++) {
                let sum = 0
                for (let k = 0; k <= r && k < len; k++) sum += src[base + k * stepI + ch]
                for (let x = 0; x < len; x++) {
                    dst[base + x * stepI + ch] = sum * inv
                    const add = x + r + 1
                    const sub = x - r
                    if (add < len) sum += src[base + add * stepI + ch]
                    if (sub >= 0) sum -= src[base + sub * stepI + ch]
                }
            }
        }
    }

    function gaussBlur(data, w, h, sigma, channels = 3) {
        if (sigma < 0.4) return
        const tmp = new Uint8ClampedArray(data.length)
        for (const size of boxesForGauss(sigma, 3)) {
            const r = Math.max(0, (size - 1) >> 1)
            blurPass(data, tmp, w, h, r, true, channels)
            blurPass(tmp, data, w, h, r, false, channels)
        }
    }

    const LEVELS = [0, 1.3, 2.8, 5, 8.5, 13]
    const LEVEL_SCALE = [1.5, 1.5, 1.0, 0.7, 0.5, 0.35]

    function paintLine(put, wave, S, line, t, hot) {
        const cnt = t === Infinity ? line.text.length : typedCount(line, t)
        if (cnt <= 0) return
        const cw = S.cw
        for (const run of line.runs) {
            const n = Math.min(run.text.length, cnt - run.c0)
            if (n <= 0) continue
            const col = S.colors[run.role] || S.colors.pun
            const font = run.role === 'cm' || run.role === 'cmt' ? 'codeI' : 'code'
            let k = 0
            while (k < n) {
                let m = Math.min(6, n - k)
                const age = hot ? t - line.times[run.c0 + k] : 9
                if (hot) {
                    if (age < 0.28) m = 1
                    else {
                        let q = 1
                        while (q < m && t - line.times[run.c0 + k + q] >= 0.28) q++
                        m = q
                    }
                }
                put(run.text.slice(k, k + m), (line.x0 + run.c0 + k) * cw, col, age < 0.28 ? 1 - age / 0.28 : 0, font)
                k += m
            }
        }
        for (const tok of line.tokens) {
            if (!(tok.err || tok.sq)) continue
            if (t !== Infinity && t < tok.t1 + 0.12) continue
            wave((line.x0 + tok.c0) * cw, (line.x0 + tok.c1) * cw)
        }
    }

    async function lineLevel(S, line, lv) {
        if (line.cache[lv]) return line.cache[lv]
        const sg = LEVELS[lv]
        const s = LEVEL_SCALE[lv]
        const pad = Math.ceil(sg * 3) + 6
        const x0 = line.x0 * S.cw - pad
        const y0 = -FS * 1.0 - pad
        const w = Math.max(2, Math.ceil((line.text.length * S.cw + pad * 2) * s))
        const h = Math.max(2, Math.ceil((FS * 1.45 + pad * 2) * s))
        const cv = createCanvas(w, h)
        const c = cv.getContext('2d')
        if (!S.theme.isLight) {
            c.fillStyle = '#000'
            c.fillRect(0, 0, w, h)
            c.globalCompositeOperation = 'lighter'
        }
        c.setTransform(s, 0, 0, s, -x0 * s, -y0 * s)
        paintLine(
            (str, x, col, hot, fk) => {
                c.font = F[fk]
                c.fillStyle = rgba(col, 1)
                c.fillText(str, x, 0)
            },
            (xa, xb) => {
                c.strokeStyle = rgba(S.theme.squiggle, 0.95)
                c.lineWidth = 2.4
                c.beginPath()
                for (let x = xa, k = 0; x <= xb; x += 4, k++) {
                    const y = FS * 0.28 + (k % 2 ? 2.5 : -0.5)
                    if (k) c.lineTo(x, y)
                    else c.moveTo(x, y)
                }
                c.stroke()
            },
            S,
            line,
            Infinity,
            false
        )
        c.setTransform(1, 0, 0, 1, 0, 0)
        const id = c.getImageData(0, 0, w, h)
        gaussBlur(id.data, w, h, sg * s, S.theme.isLight ? 4 : 3)
        c.putImageData(id, 0, 0)
        const img = await loadImage(cv.toBuffer('image/png'))
        line.cache[lv] = { img, x0, y0, s, w, h }
        return line.cache[lv]
    }

    const FOCAL = 1.25 * W

    function makeProj(cam) {
        const cr = Math.cos(cam.roll)
        const sr = Math.sin(cam.roll)
        const cp = Math.cos(cam.pitch)
        const sp = Math.sin(cam.pitch)
        const cy = Math.cos(cam.yaw)
        const sy = Math.sin(cam.yaw)
        const r00 = cy * cr - sy * sp * sr
        const r01 = -cp * sr
        const r10 = cy * sr + sy * sp * cr
        const r11 = cp * cr
        const r20 = -sy * cp
        const r21 = sp
        const z = cam.z
        const fx = cam.fx
        const fy = cam.fy
        return (x, y) => {
            const qx = (x - fx) * z
            const qy = (y - fy) * z
            const k = FOCAL / Math.max(80, FOCAL + r20 * qx + r21 * qy)
            return [W / 2 + (r00 * qx + r01 * qy) * k, H / 2 + (r10 * qx + r11 * qy) * k, k * z]
        }
    }

    function affineAt(P, x, y, w, h, up) {
        const p0 = P(x, y)
        const p1 = P(x + w, y)
        if ((p0[0] > W + 160 && p1[0] > W + 160) || (p0[0] < -160 && p1[0] < -160)) return null
        if (p0[1] > H + 200 || p0[1] < -200) return null
        const p2 = P(x, up ? y - h : y + h)
        return [(p1[0] - p0[0]) / w, (p1[1] - p0[1]) / w, (p2[0] - p0[0]) / h, (p2[1] - p0[1]) / h, p0[0], p0[1]]
    }

    function spring(o, target, w, dt) {
        const f = 1 + 2 * dt * w
        const oo = w * w
        const hoo = dt * oo
        const hhoo = dt * hoo
        const det = 1 / (f + hhoo)
        const nx = (f * o.x + dt * o.v + hhoo * target) * det
        o.v = (o.v + hoo * (target - o.x)) * det
        o.x = nx
    }

    function pullAt(tl, t) {
        let p = 0
        for (const g of tl.gaps) {
            const up = smoother(clamp((t - g.a) / 0.65))
            const dn = smoother(clamp((g.b - t) / 0.65))
            p = Math.max(p, Math.min(up, dn))
        }
        return p
    }

    function makeDirector(S) {
        const mk = x => ({ x, v: 0 })
        return {
            fx: mk(S.titleX),
            fy: mk(S.titleY),
            lz: mk(Math.log(S.zMacro * 0.64)),
            roll: mk(-0.105),
            pitch: mk(-0.038),
            yaw: mk(0.095)
        }
    }

    function focusX(S, zt, li, col) {
        const line = S.doc[li]
        const cx = (line.x0 + col) * S.cw
        const sx = line.x0 * S.cw
        return Math.max(cx - (0.14 * W) / zt, sx + (0.34 * W) / zt)
    }

    function stepCam(S, t, dt) {
        const { tl, dir, env } = S
        const car = caretAt(tl, t + 0.14)
        const carX = caretAt(tl, t + 0.22)
        const pull = pullAt(tl, t)
        const out = smoother(clamp((t - (tl.dur - 2.2)) / 1.65))
        const intro = 1 - smoother(clamp(t / S.introEnd))

        const zt =
            S.zMacro *
            mix(1, 0.58, pull) *
            mix(1, S.zFit / S.zMacro, out) *
            mix(1, 0.64, intro) *
            (1 + 0.012 * env.bass + 0.006 * Math.sin(t * 0.55))

        const zFocus = S.zMacro * mix(1, 0.58, pull)
        let fxT = focusX(S, zFocus, carX.li, carX.col)
        let fyT = car.li * LH - 0.25 * FS - pull * 1.3 * LH
        fxT = mix(fxT, S.docCx, pull * 0.42)
        fxT = mix(fxT, S.docCx, out)
        fyT = mix(fyT, S.docCy, out)
        fxT = mix(fxT, S.titleX, intro)
        fyT = mix(fyT, S.titleY, intro)

        const rollT = mix(-0.115 + 0.018 * Math.sin(t * 0.35), -0.068, out)
        const pitchT = mix(-0.04, -0.018, out) - 0.03 * pull
        const yawT = mix(0.10, 0.055, out) + 0.03 * pull

        const errX = Math.abs(fxT - dir.fx.x) * Math.exp(dir.lz.x)
        const wPos = 4.2 + 2.8 * smooth(clamp((errX - 0.35 * W) / (0.8 * W)))
        spring(dir.fx, fxT, wPos, dt)
        spring(dir.fy, fyT, 4.6, dt)
        spring(dir.lz, Math.log(zt), 2.8, dt)
        spring(dir.roll, rollT, 3.2, dt)
        spring(dir.pitch, pitchT, 3.2, dt)
        spring(dir.yaw, yawT, 3.2, dt)

        return {
            fx: dir.fx.x,
            fy: dir.fy.x,
            z: Math.exp(dir.lz.x),
            roll: dir.roll.x,
            pitch: dir.pitch.x,
            yaw: dir.yaw.x,
            pull,
            out,
            intro,
            dof: clamp(1 - 0.72 * pull - 0.92 * out, 0.06, 1),
            car
        }
    }

    const mixCol = (c, target, k) => [c[0] + (target[0] - c[0]) * k, c[1] + (target[1] - c[1]) * k, c[2] + (target[2] - c[2]) * k]
    const brightAt = d => (d < 0.65 ? 1 : 0.24 + 0.76 * Math.exp(-(d - 0.65) * 0.7))

    function setTx(ctx, a, sc = 1) {
        ctx.setTransform(a[0] * sc, a[1] * sc, a[2] * sc, a[3] * sc, a[4], a[5])
    }

    function textAt(S, P, str, x, yb, col, alpha, fk, up, sc = 1) {
        const a = affineAt(P, x, yb, Math.max(S.cw, str.length * S.cw), FS, up)
        if (!a) return
        const ctx = S.ctx
        setTx(ctx, a, sc)
        if (S.curFont !== fk) {
            ctx.font = F[fk]
            S.curFont = fk
        }
        ctx.fillStyle = rgba(col, alpha)
        ctx.fillText(str, 0, 0)
    }

    function waveAt(S, P, xa, xb, yb, alpha) {
        const ctx = S.ctx
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.strokeStyle = rgba(S.theme.squiggle, 0.95 * alpha)
        ctx.lineWidth = Math.max(1.2, 2.3 * P(xa, yb)[2])
        ctx.beginPath()
        let k = 0
        for (let x = xa; x <= xb; x += 4, k++) {
            const p = P(x, yb + FS * 0.28 + (k % 2 ? 2.5 : -0.5))
            if (k) ctx.lineTo(p[0], p[1])
            else ctx.moveTo(p[0], p[1])
        }
        ctx.stroke()
    }

    function drawLineVector(S, P, line, yb, t, alpha, hot) {
        paintLine(
            (str, x, col, h, fk) => textAt(S, P, str, x, yb, h ? mixCol(col, S.theme.hotMix, h * 0.38) : col, alpha, fk, false),
            (xa, xb) => waveAt(S, P, xa, xb, yb, alpha),
            S,
            line,
            t,
            hot
        )
    }

    function drawStrips(S, P, c, yb, alpha) {
        const ctx = S.ctx
        const strip = Math.max(16, Math.round(8 * S.cw * c.s))
        const ya = yb + c.y0
        const yc = ya + c.h / c.s
        ctx.globalAlpha = clamp(alpha)
        for (let sx = 0; sx < c.w; sx += strip) {
            const sw = Math.min(strip, c.w - sx)
            const xa = c.x0 + sx / c.s
            const xb = c.x0 + (sx + sw) / c.s
            const p0 = P(xa, ya)
            const p1 = P(xb, ya)
            if ((p0[0] > W + 200 && p1[0] > W + 200) || (p0[0] < -200 && p1[0] < -200)) continue
            const p2 = P(xa, yc)
            if (p0[1] > H + 300 && p2[1] > H + 300) continue
            if (p0[1] < -300 && p2[1] < -300) continue
            ctx.setTransform((p1[0] - p0[0]) / sw, (p1[1] - p0[1]) / sw, (p2[0] - p0[0]) / c.h, (p2[1] - p0[1]) / c.h, p0[0], p0[1])
            ctx.drawImage(c.img, sx, 0, sw, c.h, 0, 0, sw, c.h)
        }
        ctx.globalAlpha = 1
    }

    function polyPath(ctx, pts) {
        ctx.beginPath()
        pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])))
        ctx.closePath()
    }

    function quadAt(P, x0, y0, x1, y1) {
        return [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)]
    }

    function fillQuad(S, P, x0, y0, x1, y1, color) {
        const ctx = S.ctx
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        polyPath(ctx, quadAt(P, x0, y0, x1, y1))
        ctx.fillStyle = color
        ctx.fill()
    }

    function drawActiveBand(S, P, car, amt) {
        if (amt < 0.02) return
        const T = S.theme
        const yb = car.li * LH - 0.25 * FS
        const hh = 0.48 * LH
        const xa = -3.8 * S.cw
        const xb = S.rightX
        fillQuad(S, P, xa, yb - hh, xb, yb + hh, rgba(T.bandFill, T.bandAlpha * amt))
        const line = S.doc[car.li]
        const hasErr = line.tokens.some(tk => tk.role === 'err' || tk.sq)
        const accent = hasErr ? T.accentErr : T.accentOk
        fillQuad(S, P, -1.25 * S.cw, yb - hh, -1.0 * S.cw, yb + hh, rgba(accent, 0.92 * amt))
    }

    function drawReflection(S, P, car, t, amt) {
        if (amt < 0.02) return
        const ctx = S.ctx
        const line = S.doc[car.li]
        if (!line || line.born > t) return
        const yb = car.li * LH
        const axis = yb + 0.34 * FS
        const yr = 2 * axis - yb + 2
        paintLine(
            (str, x, col, h, fk) => {
                const a = affineAt(P, x, yr, Math.max(S.cw, str.length * S.cw), FS, true)
                if (!a) return
                setTx(ctx, a)
                if (S.curFont !== fk) {
                    ctx.font = F[fk]
                    S.curFont = fk
                }
                const g = ctx.createLinearGradient(0, 0, 0, -FS * 0.9)
                g.addColorStop(0, rgba(col, S.theme.reflAlpha * amt))
                g.addColorStop(1, rgba(col, 0))
                ctx.fillStyle = g
                ctx.fillText(str, 0, 0)
            },
            () => {},
            S,
            line,
            t,
            false
        )
    }

    function drawCaret(S, P, t, car, amt) {
        if (amt < 0.02) return
        const ctx = S.ctx
        const T = S.theme
        const line = S.doc[car.li]
        const x = (line.x0 + car.col) * S.cw + 1
        const yb = car.li * LH
        const idle = t - car.last
        const on = idle < 0.45 ? 1 : 0.4 + 0.6 * Math.abs(Math.sin((idle - 0.45) * 3.6))
        const hasErr = line.tokens.some(tk => tk.role === 'err' || tk.sq)
        const glowCol = hasErr ? T.accentErr : T.accentOk
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        for (const [w, a] of [[18, T.isLight ? 0.08 : 0.09], [10, T.isLight ? 0.14 : 0.18]]) {
            polyPath(ctx, quadAt(P, x - w / 2 + 2, yb - 0.95 * FS, x + w / 2 + 2, yb + 0.25 * FS))
            ctx.fillStyle = rgba(glowCol, a * on * amt)
            ctx.fill()
        }
        polyPath(ctx, quadAt(P, x, yb - 0.92 * FS, x + 4.2, yb + 0.22 * FS))
        ctx.fillStyle = rgba(T.caretCore, 0.98 * on * amt)
        ctx.fill()
    }

    function drawGhostPills(S, P, t, lo, hi) {
        const ctx = S.ctx
        const T = S.theme
        const cw = S.cw
        for (let li = lo; li <= hi; li++) {
            const line = S.doc[li]
            if (!line.ghost || t < line.t1 + 0.12) continue
            const alpha = smooth(clamp((t - (line.t1 + 0.12)) / 0.35))
            if (alpha < 0.02) continue
            const yb = li * LH
            const x0 = (line.x0 + line.text.length + 1.4) * cw
            const gw = (line.ghost.length * 0.62 + 1.6) * cw
            const y0 = yb - 0.68 * FS
            const y1 = yb + 0.16 * FS
            fillQuad(S, P, x0, y0, x0 + gw, y1, rgba(T.ghostBg, 0.9 * alpha))
            ctx.setTransform(1, 0, 0, 1, 0, 0)
            polyPath(ctx, quadAt(P, x0, y0, x0 + gw, y1))
            ctx.strokeStyle = rgba(T.ghostBorder, 0.9 * alpha)
            ctx.lineWidth = Math.max(1, 1.2 * P(x0, y0)[2])
            ctx.stroke()
            textAt(S, P, line.ghost, x0 + 0.75 * cw, yb - 0.06 * FS, T.ghostText, 0.92 * alpha, 'codeR', false, 0.56)
        }
    }

    function drawPopup(S, P, t, car, amt) {
        if (amt < 0.02) return
        const ctx = S.ctx
        const T = S.theme
        for (const li of [car.li, car.li - 1]) {
            const line = S.doc[li]
            if (!line) continue
            for (const tok of line.tokens) {
                if (!tok.pop) continue
                const tin = tok.t0 + (tok.t1 - tok.t0) * 0.25
                const tout = tok.t1 + 0.45
                if (t < tin || t > tout + 0.18) continue
                const a = smooth(clamp((t - tin) / 0.16)) * (1 - smooth(clamp((t - tout) / 0.2))) * amt
                if (a < 0.02) continue
                const rows = tok.pop
                const cw = S.cw
                const rh = 0.76 * LH
                const cols = Math.max(...rows.map(r => r.label.length + r.detail.length)) + 6
                const x0 = (line.x0 + tok.c0) * cw - 0.4 * cw
                const y0 = li * LH + 0.52 * LH
                const x1 = x0 + Math.max(18, cols * 0.78) * cw
                const y1 = y0 + rows.length * rh + 8
                ctx.setTransform(1, 0, 0, 1, 0, 0)
                polyPath(ctx, quadAt(P, x0, y0, x1, y1))
                ctx.fillStyle = rgba(T.popBg, 0.97 * a)
                ctx.fill()
                ctx.strokeStyle = rgba(T.popBorder, 0.92 * a)
                ctx.lineWidth = Math.max(1, 1.6 * P(x0, y0)[2])
                ctx.stroke()
                rows.forEach((r, idx) => {
                    const ry = y0 + 4 + idx * rh
                    if (r.selected) {
                        fillQuad(S, P, x0 + 6, ry + 2, x1 - 6, ry + rh - 2, rgba(T.popSel, 0.94 * a))
                    }
                    const dotCol = r.selected ? T.accentOk : T.popDim
                    fillQuad(S, P, x0 + 0.6 * cw, ry + 0.36 * rh, x0 + 1.0 * cw, ry + 0.62 * rh, rgba(dotCol, a))
                    textAt(S, P, r.label, x0 + 1.5 * cw, ry + 0.7 * rh, r.selected ? T.popText : T.popDim, a, r.selected ? 'codeB' : 'codeR', false, 0.66)
                    const dw = r.detail.length * cw * 0.54
                    textAt(S, P, r.detail, x1 - dw - 0.8 * cw, ry + 0.68 * rh, r.selected ? T.popDet : T.popDetDim, a * 0.9, 'codeR', false, 0.54)
                })
            }
        }
    }

    function drawRustChrome(S, P, amt) {
        if (amt < 0.02) return
        const T = S.theme
        const cw = S.cw
        const ch = S.chrome
        const tx = -3.4 * cw
        const ty = ch.tabY
        fillQuad(S, P, tx, ty - 0.98 * LH, tx + ch.wTab1, ty + 0.22 * LH, rgba(T.tabBg, 0.94 * amt))
        fillQuad(S, P, tx, ty - 0.98 * LH, tx + ch.wTab1, ty - 0.98 * LH + 4, rgba(T.accentErr, 0.95 * amt))
        fillQuad(S, P, tx + 0.5 * cw, ty - 0.62 * LH, tx + 1.85 * cw, ty - 0.08 * LH, rgba([185, 92, 48], 0.95 * amt))
        textAt(S, P, 'RS', tx + 0.62 * cw, ty - 0.2 * LH, [255, 235, 220], amt, 'uiB', false, 0.44)
        textAt(S, P, ch.tab1, tx + 2.25 * cw, ty - 0.2 * LH, T.tabText, amt, 'uiB', false, 0.6)
        fillQuad(S, P, tx + ch.wTab1 - 1.15 * cw, ty - 0.48 * LH, tx + ch.wTab1 - 0.72 * cw, ty - 0.22 * LH, rgba([234, 179, 8], 0.95 * amt))

        const t2x = tx + ch.wTab1 + 0.8 * cw
        fillQuad(S, P, t2x, ty - 0.62 * LH, t2x + 1.35 * cw, ty - 0.08 * LH, rgba([130, 74, 52], 0.78 * amt))
        textAt(S, P, 'RS', t2x + 0.12 * cw, ty - 0.2 * LH, [245, 230, 220], amt * 0.85, 'uiB', false, 0.44)
        textAt(S, P, 'memories.rs', t2x + 1.75 * cw, ty - 0.2 * LH, T.tabDim, amt * 0.85, 'ui', false, 0.6)

        const by = ch.crumbY
        textAt(S, P, ch.crumb, tx + 0.2 * cw, by, T.crumbText, amt * 0.9, 'ui', false, 0.52)
        fillQuad(S, P, tx, by + 0.28 * LH, S.rightX, by + 0.31 * LH, rgba(T.divider, 0.8 * amt))
    }

    function drawTerminal(S, P, t, amt) {
        if (amt < 0.02) return
        const T = S.theme
        const cw = S.cw
        const ty = S.termY
        const tx = -3.4 * cw
        fillQuad(S, P, tx, ty, S.rightX, ty + 3.6 * LH, rgba(T.termBg, 0.96 * amt))
        fillQuad(S, P, tx, ty, S.rightX, ty + 2, rgba(T.termBorder, 0.9 * amt))
        textAt(S, P, 'PROBLEMS   OUTPUT', tx + 0.4 * cw, ty + 0.62 * LH, T.termDim, amt * 0.85, 'ui', false, 0.5)
        textAt(S, P, 'TERMINAL', tx + 9.2 * cw, ty + 0.62 * LH, T.termText, amt, 'uiB', false, 0.52)
        fillQuad(S, P, tx + 9.2 * cw, ty + 0.8 * LH, tx + 12.8 * cw, ty + 0.84 * LH, rgba(T.accentErr, amt))
        textAt(S, P, 'DEBUG CONSOLE', tx + 14.0 * cw, ty + 0.62 * LH, T.termDim, amt * 0.85, 'ui', false, 0.5)

        textAt(S, P, `${S.meta.artistSlug}/${S.meta.slug}`, tx + 0.4 * cw, ty + 1.52 * LH, S.colors.ty, amt, 'codeB', false, 0.55)
        const mOff = (S.meta.artistSlug.length + S.meta.slug.length + 2.5) * cw * 0.55
        textAt(S, P, 'main*', tx + 0.4 * cw + mOff, ty + 1.52 * LH, S.colors.kw, amt, 'codeR', false, 0.55)
        textAt(S, P, 'cargo run --release', tx + 0.4 * cw + mOff + 3.6 * cw, ty + 1.52 * LH, T.termText, amt, 'codeB', false, 0.55)
        textAt(S, P, `  Compiling ${S.meta.slug} v0.1.0`, tx + 0.4 * cw, ty + 2.22 * LH, T.termOut, amt * 0.9, 'codeR', false, 0.54)
        if (t >= S.tl.lastT - 0.3) {
            textAt(S, P, `error: still_${S.meta.slug}`, tx + 0.4 * cw, ty + 2.92 * LH, S.colors.err, amt, 'codeB', false, 0.56)
        }
    }

    function drawGutter(S, P, t, cam, car, lo, hi) {
        const T = S.theme
        const cw = S.cw
        for (let li = lo; li <= hi; li++) {
            const line = S.doc[li]
            if (line.born > t) continue
            const yb = li * LH
            const d = Math.abs(yb - 0.25 * FS - cam.fy) / LH
            const lam = clamp((d - 1.35) * 1.45 * cam.dof, 0, 5)
            const b = brightAt(d) * (1 - smooth(clamp((lam - 0.35) / 1.2)))
            if (b < 0.02) continue
            const num = String(li + 1).padStart(2, '0')
            const col = li === car.li ? T.gutterAct : T.gutterDim
            textAt(S, P, num, -3.2 * cw, yb, col, b, 'codeR', false, 0.72)
        }
    }

    async function makeBackground(theme) {
        const cv = createCanvas(W, H)
        const c = cv.getContext('2d')
        const g = c.createLinearGradient(0, 0, 0, H)
        g.addColorStop(0, theme.bgStops[0])
        g.addColorStop(0.5, theme.bgStops[1])
        g.addColorStop(1, theme.bgStops[2])
        c.fillStyle = g
        c.fillRect(0, 0, W, H)
        return loadImage(cv.toBuffer('image/png'))
    }

    function makeLuts(seed, isLight) {
        const vig = new Float32Array(W * H)
        const strength = isLight ? 0.14 : 0.72
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                const dx = (x - W / 2) / (W / 2)
                const dy = (y - H / 2) / (H / 2)
                const r = Math.sqrt(dx * dx * 0.88 + dy * dy * 0.96)
                vig[y * W + x] = 1 - strength * smooth(clamp((r - 0.32) / 0.9))
            }
        }
        const rnd = makeRng(seed ^ 0x77aa11)
        const noise = new Int8Array(65536)
        const amp = isLight ? 1.5 : 3.0
        for (let i = 0; i < noise.length; i++) noise[i] = Math.round((rnd() + rnd() - 1.0) * amp)
        return { vig, noise }
    }

    async function initScene({ track, artist, lines, dur, seed, audio, themeName, fps }) {
        await loadFonts()
        const theme = THEMES[themeName === 'light' ? 'light' : 'dark']
        const colors = Object.fromEntries(Object.entries(theme.palette).map(([k, v]) => [k, hex(v)]))
        const canvas = createCanvas(W, H)
        const ctx = canvas.getContext('2d')
        ctx.font = F.code
        const cw = ctx.measureText('M').width
        const parts = compileRustUnits(lines, seed)
        if (!parts.units.length) throw new Error('Lirik tidak bisa diubah jadi kode (bukan huruf latin?).')
        const meta = nameParts(track, artist)
        const doc = buildRustDoc(parts, meta)
        doc.forEach(l => (l.cache = []))
        const tl = buildTimeline(doc, parts.units, dur)

        const maxCols = Math.max(...doc.map(l => l.x0 + l.text.length + (l.ghost ? l.ghost.length * 0.65 + 3 : 0)), 30)
        const rightX = (maxCols + 4) * cw
        const termY = (doc.length + 0.7) * LH
        const top = -3.0 * LH
        const bottom = termY + 3.6 * LH
        const tab1 = meta.file
        const chrome = {
            tab1,
            wTab1: Math.max(10 * cw, (tab1.length * 0.68 + 4.2) * cw),
            crumb: `${meta.artistSlug}  >  src  >  ${tab1}  >  async fn ${meta.fn}()`,
            tabY: -2.2 * LH,
            crumbY: -1.1 * LH
        }

        const S = {
            canvas,
            ctx,
            cw,
            doc,
            tl,
            seed,
            meta,
            chrome,
            rightX,
            termY,
            audio,
            theme,
            colors,
            fps,
            env: { bass: 0, rms: 0, onset: 0 },
            curFont: '',
            zMacro: (0.068 * W) / cw,
            zFit: Math.min((0.78 * H) / (bottom - top), (0.82 * W) / (rightX + 4 * cw)),
            docCx: (rightX - 3.4 * cw) / 2,
            docCy: (top + bottom) / 2,
            titleX: 10 * cw,
            titleY: 0.4 * LH,
            introEnd: clamp(tl.firstBorn - 0.1, 0.9, 1.9),
            bg: await makeBackground(theme),
            glow: makeGlowState(),
            luts: makeLuts(seed, theme.isLight),
            rnd: makeRng(seed ^ 0x1975),
            dur
        }
        S.dir = makeDirector(S)
        return S
    }

    function envAt(a, f, fps) {
        if (!a) {
            const t = f / fps
            return { bass: 0.4 + 0.3 * Math.sin(t * 2 * Math.PI * 1.6), rms: 0.4, onset: 0 }
        }
        const i = Math.min(f, a.bass.length - 1)
        return { bass: a.bass[i], rms: a.rms[i], onset: a.onset[i] }
    }

    function makeGlowState() {
        const gw = W >> 3
        const gh = H >> 3
        const gx0 = new Int16Array(W)
        const gfx = new Float32Array(W)
        for (let x = 0; x < W; x++) {
            const f = (x - 4) / 8
            const i = clamp(Math.floor(f), 0, gw - 1)
            gx0[x] = i
            gfx[x] = clamp(f - i, 0, 1)
        }
        const gy0 = new Int16Array(H)
        const gfy = new Float32Array(H)
        for (let y = 0; y < H; y++) {
            const f = (y - 4) / 8
            const i = clamp(Math.floor(f), 0, gh - 1)
            gy0[y] = i
            gfy[y] = clamp(f - i, 0, 1)
        }
        return {
            gw,
            gh,
            a8: new Uint8ClampedArray(gw * gh * 4),
            a16: new Uint8ClampedArray((gw >> 1) * (gh >> 1) * 4),
            rb: new Float32Array((gw + 1) * 3),
            gx0,
            gfx,
            gy0,
            gfy
        }
    }

    function makeGlow(src, G) {
        const { a8, a16, gw, gh } = G
        for (let y = 0; y < gh; y++) {
            for (let x = 0; x < gw; x++) {
                let r = 0
                let g = 0
                let b = 0
                for (let k = 0; k < 4; k++) {
                    const i = ((y * 8 + (k & 2 ? 6 : 2)) * W + x * 8 + (k & 1 ? 6 : 2)) << 2
                    const rr = src[i]
                    const gg = src[i + 1]
                    const bb = src[i + 2]
                    const v = rr > gg ? (rr > bb ? rr : bb) : gg > bb ? gg : bb
                    if (v > 42) {
                        let kk = (v - 42) / 160
                        if (kk > 1) kk = 1
                        kk = kk * kk * 1.25
                        r += rr * kk
                        g += gg * kk
                        b += bb * kk
                    }
                }
                const o = (y * gw + x) << 2
                a8[o] = r * 0.25
                a8[o + 1] = g * 0.25
                a8[o + 2] = b * 0.25
                a8[o + 3] = 255
            }
        }
        const w2 = gw >> 1
        const h2 = gh >> 1
        for (let y = 0; y < h2; y++) {
            for (let x = 0; x < w2; x++) {
                const o = (y * w2 + x) << 2
                const i0 = (y * 2 * gw + x * 2) << 2
                const i1 = i0 + (gw << 2)
                for (let c = 0; c < 3; c++) a16[o + c] = (a8[i0 + c] + a8[i0 + 4 + c] + a8[i1 + c] + a8[i1 + 4 + c]) >> 2
                a16[o + 3] = 255
            }
        }
        gaussBlur(a8, gw, gh, 1.8)
        gaussBlur(a16, w2, h2, 1.6)
        for (let y = 0; y < gh; y++) {
            const sy = Math.min(h2 - 1, y >> 1) * w2
            for (let x = 0; x < gw; x++) {
                const i = (y * gw + x) << 2
                const j = (sy + Math.min(w2 - 1, x >> 1)) << 2
                a8[i] = a8[i] * 0.8 + a16[j] * 0.95
                a8[i + 1] = a8[i + 1] * 0.8 + a16[j + 1] * 0.95
                a8[i + 2] = a8[i + 2] * 0.8 + a16[j + 2] * 0.95
            }
        }
        return a8
    }

    function finalize(S, fade, gAmt) {
        const src = S.ctx.getImageData(0, 0, W, H).data
        const out = new Uint8ClampedArray(W * H * 4)
        const { vig, noise } = S.luts
        const nx = (S.rnd() * 256) | 0
        const ny = (S.rnd() * 256) | 0
        const nf = fade >= 0.999 ? 1 : fade

        if (S.theme.isLight) {
            const fb = S.theme.fadeBg
            const invF = 1 - fade
            for (let y = 0; y < H; y++) {
                const row = y * W
                const nrow = ((y + ny) & 255) << 8
                for (let x = 0; x < W; x++) {
                    const i = (row + x) << 2
                    const v = vig[row + x]
                    const n = noise[nrow + ((x + nx) & 255)] * nf
                    out[i] = (src[i] * v * fade + fb[0] * invF) + n
                    out[i + 1] = (src[i + 1] * v * fade + fb[1] * invF) + n
                    out[i + 2] = (src[i + 2] * v * fade + fb[2] * invF) + n
                    out[i + 3] = 255
                }
            }
            return Buffer.from(out.buffer, out.byteOffset, out.byteLength)
        }

        const G = S.glow
        const gl = makeGlow(src, G)
        const { gw, gh, rb, gx0, gfx, gy0, gfy } = G
        for (let y = 0; y < H; y++) {
            const row = y * W
            const nrow = ((y + ny) & 255) << 8
            const y0 = gy0[y]
            const y1 = y0 + 1 < gh ? y0 + 1 : y0
            const wy = gfy[y]
            for (let gx = 0; gx < gw; gx++) {
                const i0 = (y0 * gw + gx) << 2
                const i1 = (y1 * gw + gx) << 2
                const o = gx * 3
                rb[o] = (gl[i0] + (gl[i1] - gl[i0]) * wy) * gAmt
                rb[o + 1] = (gl[i0 + 1] + (gl[i1 + 1] - gl[i0 + 1]) * wy) * gAmt
                rb[o + 2] = (gl[i0 + 2] + (gl[i1 + 2] - gl[i0 + 2]) * wy) * gAmt
            }
            rb[gw * 3] = rb[gw * 3 - 3]
            rb[gw * 3 + 1] = rb[gw * 3 - 2]
            rb[gw * 3 + 2] = rb[gw * 3 - 1]
            for (let x = 0; x < W; x++) {
                const i = (row + x) << 2
                const k = gx0[x] * 3
                const f = gfx[x]
                const v = vig[row + x] * fade
                const n = noise[nrow + ((x + nx) & 255)] * nf
                out[i] = (src[i] + rb[k] + (rb[k + 3] - rb[k]) * f) * v + n
                out[i + 1] = (src[i + 1] + rb[k + 1] + (rb[k + 4] - rb[k + 1]) * f) * v + n
                out[i + 2] = (src[i + 2] + rb[k + 2] + (rb[k + 5] - rb[k + 2]) * f) * v + n
                out[i + 3] = 255
            }
        }
        return Buffer.from(out.buffer, out.byteOffset, out.byteLength)
    }

    async function renderFrame(S, f) {
        const fps = S.fps
        const t = f / fps
        const env = envAt(S.audio, f, fps)
        S.env = env
        const cam = stepCam(S, t, 1 / fps)
        const P = makeProj(cam)
        const ctx = S.ctx
        const doc = S.doc
        const blend = S.theme.blend
        S.curFont = ''

        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = 1
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.drawImage(S.bg, 0, 0)

        const car = caretAt(S.tl, t)
        const span = (1.05 * H) / cam.z
        const lo = clamp(Math.floor((cam.fy - span) / LH), 0, doc.length - 1)
        const hi = clamp(Math.ceil((cam.fy + span) / LH), 0, doc.length - 1)
        const calm = (1 - 0.7 * cam.pull) * (1 - cam.out)

        drawActiveBand(S, P, car, calm)
        ctx.globalCompositeOperation = blend
        drawReflection(S, P, car, t, calm)

        for (let li = lo; li <= hi; li++) {
            const line = doc[li]
            if (line.born > t) continue
            const yb = li * LH
            const d = Math.abs(yb - 0.25 * FS - cam.fy) / LH
            const bright = brightAt(d)
            if (bright < 0.015) continue
            const lam = clamp((d - 1.35) * 1.45 * cam.dof, 0, 5)
            const recent = t < line.t1 + 0.35
            const bm = recent ? 0 : smooth(clamp((lam - 0.35) / 0.55))
            if (bm < 0.999) {
                ctx.globalCompositeOperation = blend
                drawLineVector(S, P, line, yb, t, bright * (1 - bm), recent)
            }
            if (bm > 0.001) {
                const lf = Math.max(1, lam)
                const l0 = Math.min(5, Math.floor(lf))
                const fr = l0 >= 5 ? 0 : lf - l0
                ctx.globalCompositeOperation = blend
                drawStrips(S, P, await lineLevel(S, line, l0), yb, bright * bm * (1 - fr))
                if (fr > 0.01) drawStrips(S, P, await lineLevel(S, line, l0 + 1), yb, bright * bm * fr)
            }
        }

        ctx.globalCompositeOperation = blend
        drawGutter(S, P, t, cam, car, lo, hi)
        ctx.globalCompositeOperation = 'source-over'
        drawRustChrome(S, P, 1 - smooth(clamp((Math.abs(S.chrome.tabY - cam.fy) / LH - 3.5) / 4.5)))
        drawGhostPills(S, P, t, lo, hi)
        drawPopup(S, P, t, car, calm)
        drawTerminal(S, P, t, clamp(Math.max(cam.out, 1 - smooth(clamp((S.termY - cam.fy) / LH - 4.0) / 3.0))))
        ctx.globalCompositeOperation = blend
        drawCaret(S, P, t, car, 1 - 0.85 * cam.out)

        const fade = Math.min(smoother(clamp(t / 0.45)), 1 - smoother(clamp((t - (S.dur - 0.55)) / 0.55)))
        return finalize(S, fade, (0.58 + 0.25 * env.rms + 0.2 * env.bass) * (0.65 + 0.35 * fade))
    }

    function decodePcm(file, start, dur) {
        return new Promise((resolve, reject) => {
            const p = spawn(FFMPEG_BIN, ['-v', 'error', '-ss', String(start), '-t', String(dur + 0.2), '-i', file, '-vn', '-ac', '1', '-ar', '8000', '-f', 'f32le', 'pipe:1'], {
                stdio: ['ignore', 'pipe', 'pipe']
            })
            const chunks = []
            const timer = setTimeout(() => {
                p.kill('SIGKILL')
                reject(new Error('decode timeout'))
            }, 60000)
            p.stdout.on('data', d => chunks.push(d))
            p.on('error', e => {
                clearTimeout(timer)
                reject(e)
            })
            p.on('close', code => {
                clearTimeout(timer)
                code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`decode exit ${code}`))
            })
        })
    }

    function buildEnv(buf, frames, fps) {
        const n = Math.floor(buf.length / 4)
        if (n < 800) return null
        const x = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + n * 4))
        const spf = 8000 / fps
        const rms = new Float32Array(frames)
        const bass = new Float32Array(frames)
        let y = 0
        for (let f = 0; f < frames; f++) {
            const a = Math.floor(f * spf)
            const b = Math.min(n, Math.floor((f + 1) * spf))
            let s = 0
            let sb = 0
            for (let i = a; i < b; i++) {
                y += 0.068 * (x[i] - y)
                s += x[i] * x[i]
                sb += y * y
            }
            const c = Math.max(1, b - a)
            rms[f] = Math.sqrt(s / c)
            bass[f] = Math.sqrt(sb / c)
        }
        const norm = arr => {
            const sorted = Float32Array.from(arr).sort()
            const p = sorted[Math.floor(sorted.length * 0.95)] || 1e-6
            return arr.map(v => clamp(v / Math.max(p, 1e-6)))
        }
        const r = norm(rms)
        const bn = norm(bass)
        const sm = new Float32Array(frames)
        const onset = new Float32Array(frames)
        const decay = Math.pow(0.86, 30 / fps)
        const win = Math.max(6, Math.round(6 * (fps / 30)))
        const rmsAlpha = 1 - Math.pow(0.65, 30 / fps)
        let env = 0
        for (let f = 0; f < frames; f++) {
            env = Math.max(bn[f], env * decay)
            sm[f] = env
            let mean = 0
            for (let k = 1; k <= win; k++) mean += bn[Math.max(0, f - k)]
            onset[f] = clamp((bn[f] - mean / win - 0.12) * 3)
        }
        const rs = new Float32Array(frames)
        let acc = 0
        for (let f = 0; f < frames; f++) {
            acc += (r[f] - acc) * rmsAlpha
            rs[f] = acc
        }
        return { bass: sm, rms: rs, onset }
    }

    function probeFfmpeg() {
        for (const vf of ['scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', 'format=yuv420p']) {
            const r = spawnSync(FFMPEG_BIN, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=0.2:r=10', '-vf', vf, '-c:v', 'libx264', '-preset', 'ultrafast', '-f', 'null', '-'], {
                encoding: 'utf8',
                timeout: 20000
            })
            if (r.status === 0) return vf
        }
        return null
    }

    function startEncoder({ out, audio, start, dur, vf, fps }) {
        const maxMb = fps >= 120 ? 36 : 20
        const kbps = clamp(Math.floor((maxMb * 8192) / dur) - 160, 1800, fps >= 120 ? 11000 : 6500)
        const level = fps >= 120 ? '5.1' : '4.2'
        const args = ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', 'pipe:0']
        if (audio) args.push('-ss', String(start), '-t', String(dur), '-i', audio.file)
        args.push('-map', '0:v:0')
        if (audio) args.push('-map', '1:a:0')
        args.push('-vf', vf, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-maxrate', `${kbps}k`, '-bufsize', `${kbps * 2}k`)
        args.push('-profile:v', 'high', '-level', level, '-pix_fmt', 'yuv420p', '-r', String(fps), '-g', String(fps * 2))
        if (vf.includes('bt709')) args.push('-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709')
        if (audio) {
            args.push('-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2')
            args.push('-af', `afade=t=in:st=0:d=0.25,afade=t=out:st=${Math.max(0, dur - 0.6).toFixed(2)}:d=0.6,apad`, '-shortest')
        }
        args.push('-movflags', '+faststart', out)
        const p = spawn(FFMPEG_BIN, args, { stdio: ['pipe', 'ignore', 'pipe'] })
        let err = ''
        let failed = null
        p.stderr.on('data', d => (err = (err + d.toString()).slice(-600)))
        p.stdin.on('error', e => (failed = failed || e))
        p.on('error', e => (failed = failed || e))
        const done = new Promise(resolve => p.on('close', code => resolve(code)))
        return {
            write: buf =>
                new Promise((resolve, reject) => {
                    if (failed) return reject(failed)
                    p.stdin.write(buf, e => (e ? reject(e) : resolve()))
                }),
            finish: async () => {
                p.stdin.end()
                const code = await done
                if (code !== 0) throw new Error(`ffmpeg gagal (${code}) ${err.trim().split('\n').slice(-2).join(' ')}`)
            },
            abort: () => {
                try {
                    p.kill('SIGKILL')
                } catch {}
            }
        }
    }

    async function renderVideo(S, enc, frames) {
        const limit = Date.now() + 25 * 60 * 1000
        for (let f = 0; f < frames; f++) {
            if (Date.now() > limit) throw new Error('Render terlalu lama, coba durasi yang lebih pendek.')
            await enc.write(await renderFrame(S, f))
        }
        await enc.finish()
    }

    const active = (handler.active ??= new Set())
    const keyOf = msg => `${msg.chat || msg.key?.remoteJid}:${msg.sender || msg.key?.participant || ''}`

    const chat = m.chat || m.key?.remoteJid
    const say = t => m.reply(t)
    const key = keyOf(m)
    const prefix = ((m.text || m.body || '').match(new RegExp(`^(\\S?)${COMMAND}\\b`, 'i')) || [])[1] ?? '.'
    const p = `${prefix}${COMMAND}`
    const strip = v => (v || '').replace(new RegExp(`^\\S?${COMMAND}\\b\\s*`, 'i'), '')
    const raw = [strip(m.text), strip(m.msg?.caption), strip(m.body)].map(v => (v || '').trim()).find(Boolean) || ''
    const args = parseArgs(raw)
    const usage = [
        '*IDE Lyric 3 (Rust 60fps / 120fps)*',
        'Lirik lagu diketik jadi kode Rust di editor 3D smooth dengan pilihan tema hitam/putih dan 60fps/120fps.',
        '',
        `Format  : ${p} <judul lagu> <mulai> <akhir> [hitam|putih] [60fps|120fps]`,
        `Contoh  : ${p} About You The 1975 0:01 0:33`,
        `Custom  : ${p} About You The 1975 0:01 0:33 putih 120fps`,
        '',
        `Waktu boleh 0:01 atau 1s. Tanpa waktu, otomatis 30 detik dari awal lirik.`,
        `Durasi ${MIN_SEC}-${MAX_SEC} detik (maksimal 1 menit). Default: hitam, ${DEFAULT_FPS}fps.`,
        'Audio dicari otomatis. Kalau gagal, reply audio atau video lagunya lalu kirim command yang sama.'
    ].join('\n')

    if (!args.query) return say(usage)

    if (active.has(key)) {
        await react(sock, chat, m.key, '⏳')
        return say('Prosesmu sebelumnya masih berjalan, tunggu sebentar.')
    }
    if (active.size >= 2) return say('Server lagi merender 2 video sekaligus, coba lagi beberapa saat ya.')

    active.add(key)
    await react(sock, chat, m.key, '⏳')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idelyric3-'))

    try {
        const vf = probeFfmpeg()
        if (!vf) throw new Error('ffmpeg dengan libx264 tidak tersedia di server bot.')

        const info = await findLyrics(args)
        if (!info) throw new Error(`Lirik tersinkron tidak ketemu. Coba tulis judul dan artis, contoh: ${p} About You - The 1975 0:01 0:33`)

        const firstRow = info.rows.find(r => r.text && r.text.trim())
        const start = args.start === null ? Math.max(0, (firstRow?.time ?? 0) - 0.4) : args.start
        let end = args.end === null ? start + 30 : args.end
        if (end <= start) throw new Error('Waktu akhir harus lebih besar dari waktu mulai.')
        if (end - start > MAX_SEC) end = start + MAX_SEC

        let audio = null
        let audioNote = ''
        try {
            audio = await quotedAudio(m, dir)
        } catch {}
        if (!audio) {
            try {
                audio = await findAudio(info, dir)
            } catch (e) {
                audioNote = String(e.message || e).slice(0, 200)
            }
        }
        if (audio && audio.duration && end > audio.duration) end = Math.min(end, audio.duration)
        if (audio && audio.duration && end - start < MIN_SEC) {
            audio = null
            audioNote = 'rentang waktu melewati durasi audio'
        }
        const dur = Math.round((end - start) * 10) / 10
        if (dur < MIN_SEC) throw new Error(`Durasi minimal ${MIN_SEC} detik.`)

        const lines = selectLines(info.rows, start, start + dur)
        if (!lines.length) throw new Error('Tidak ada lirik di rentang waktu itu. Cek lagi waktu mulai dan akhirnya.')

        const fps = args.fps
        const totalFrames = Math.round(dur * fps)
        let env = null
        if (audio) {
            try {
                env = buildEnv(await decodePcm(audio.file, start, dur), totalFrames, fps)
            } catch {}
        }

        const title = `${info.track}${info.artist ? ' - ' + info.artist : ''}`
        const themeLabel = args.theme === 'light' ? 'putih' : 'hitam'
        await say(
            `${title}\n${fmtClock(start)} - ${fmtClock(start + dur)} | ${lines.length} baris | ${fps}fps | tema ${themeLabel} | ${audio ? 'audio ok' : 'tanpa audio'}\nLagi dirender...`
        )

        const S = await initScene({
            track: info.track,
            artist: info.artist,
            lines,
            dur,
            seed: hashStr(`${info.track}|${info.artist}|${Math.round(start)}`),
            audio: env,
            themeName: args.theme,
            fps
        })
        const out = path.join(dir, 'out.mp4')
        const enc = startEncoder({ out, audio, start, dur, vf, fps })
        try {
            await renderVideo(S, enc, totalFrames)
        } catch (e) {
            enc.abort()
            throw e
        }

        const video = fs.readFileSync(out)
        const caption = `${title}\n${fmtClock(start)} - ${fmtClock(start + dur)} | ${fps}fps | tema ${themeLabel}${
            audio ? '' : `\nAudio gagal diambil${audioNote ? ` (${audioNote})` : ''}. Reply audio lagunya lalu kirim ulang command yang sama untuk memasukkan suara.`
        }`
        await sock.sendMessage(chat, { video, caption, mimetype: 'video/mp4' }, { quoted: m })
        await react(sock, chat, m.key, '✅')
    } catch (error) {
        console.error('[IDELYRIC3]', error)
        await react(sock, chat, m.key, '❌')
        await say(`Gagal: ${error.message}`)
    } finally {
        active.delete(key)
        try {
            fs.rmSync(dir, { recursive: true, force: true })
        } catch {}
    }
}

handler.command = ['idelyric3']

// Adaptasi Furina (CommonJS): isi handler di atas dipertahankan utuh,
// hanya export ESM diganti module.exports.
module.exports = handler