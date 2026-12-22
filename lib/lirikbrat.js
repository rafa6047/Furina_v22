/** Code Lyrics Brat Result Nya https://whatsapp.com/channel/0029VbDFKVS8PgsECt37jB0c/506
 *
 * Adaptasi Furina MD (CommonJS):
 * - Seluruh implementasi asli dipertahankan: generateLirikBrat(), askYonzGemini(),
 *   parseDuration(), toAssTime(), escapeAss(), parseLrc(), pencarian lagu/lirik,
 *   sinkronisasi LRC, pemilihan reff via Gemini, custom range, custom lirik,
 *   rendering ASS + FFmpeg, GIF monkey.gif bila tersedia, cleanup temp.
 * - Yang disesuaikan hanya: import/export, sumber API key, folder temp,
 *   binary ffmpeg, validasi buffer/MIME sebelum kirim, dan logging error.
 * - API key TIDAK ditulis di kode. Isi salah satu:
 *     1) environment variable YONZ_API_KEY, atau
 *     2) global.yonzApiKey di settings.js
 **/
const fs = require('fs')
const path = require('path')
const { exec } = require('child_process')
const util = require('util')

// Furina memakai global.mess, source asli memakai global.msg.
// Jembatani tanpa mengubah logika handler di bawah.
global.msg = global.msg || {}
if (!global.msg.wait) global.msg.wait = (global.mess && global.mess.wait) || '⏳'
if (!global.msg.eror) global.msg.eror = '❌'

let handler = async (m, {
    conn,
    text
}) => {
    const react = async (emoji) => {
        try {
            await conn.sendMessage(m.chat, {
                react: {
                    text: emoji,
                    key: m.key
                }
            })
        } catch (e) {
            console.error('[LIRIKBRAT] gagal react:', e.message)
        }
    }

    if (!text) {
        return m.reply(
            `⌜ ᴄᴏɴᴛᴏʜ ᴘᴇɴɢɢᴜɴᴀᴀɴ ⌟\n\n` +
            `• *.lirikbrat ayo senyumlah* (Auto Reff)\n` +
            `• *.lirikbrat ayo senyumlah | awal* (Dari Awal)\n` +
            `• *.lirikbrat seluruh cinta | 1:15-1:45* (Custom Menit)\n` +
            `• *.lirikbrat ayo senyumlah | tersenyum ayo* (Custom Lirik)`
        )
    }

    if (!YONZ_KEY) {
        await react('❌')
        return m.reply(
            `⌜ ᴀᴘɪ ᴋᴇʏ ʙᴇʟᴜᴍ ᴅɪɪsɪ ⌟\n\n` +
            `Fitur .lirikbrat/.lirikvid2 butuh API key Yonz.\n` +
            `Isi environment variable *YONZ_API_KEY* atau *global.yonzApiKey* di settings.js, lalu restart bot.`
        )
    }

    await react(global.msg.wait)

    let outPath

    try {
        const result = await generateLirikBrat(text)
        outPath = result.outPath

        const videoBuffer = fs.readFileSync(outPath)
        if (!Buffer.isBuffer(videoBuffer) || videoBuffer.length < 1024) {
            throw new Error('Hasil render video kosong/rusak, tidak dikirim ke WhatsApp')
        }
        // Cek magic bytes MP4 (ftyp) supaya halaman error tidak terkirim sebagai video
        if (videoBuffer.subarray(4, 8).toString() !== 'ftyp') {
            throw new Error('Hasil render bukan MP4 valid (magic bytes ftyp tidak ditemukan)')
        }

        await conn.sendMessage(
            m.chat,
            {
                video: videoBuffer,
                mimetype: 'video/mp4',
                fileName: 'lirikbrat.mp4',
                caption:
                    `⌜ ʟɪʀɪᴋ ᴠɪᴅᴇᴏ ⌟\n\n` +
                    `• *ᴊᴜᴅᴜʟ:* ${result.title}\n` +
                    `• *ᴀʀᴛɪs:* ${result.artist}\n` +
                    `• *ʙᴀɢɪᴀɴ:* ${result.mode}`
            },
            { quoted: m }
        )

        await react('✅')
    } catch (err) {
        console.error('[LIRIKBRAT]', err)
        await react(global.msg.eror)
        await m.reply(`⌜ ɢᴀɢᴀʟ ᴍᴇᴍʙᴜᴀᴛ ᴠɪᴅᴇᴏ ⌟\n\n${err.message}`)
    } finally {
        if (outPath && fs.existsSync(outPath)) {
            fs.unlinkSync(outPath)
        }
    }
}

handler.command = ['lirikbrat', 'lirikvid2']
handler.tags = ['maker', 'media']
handler.help = ['lirikbrat <judul lagu>']

module.exports = handler
// Diekspor juga untuk pengujian; handler di atas tetap pintu masuk command.
module.exports.generateLirikBrat = generateLirikBrat
module.exports.askYonzGemini = askYonzGemini
module.exports.parseDuration = parseDuration
module.exports.toAssTime = toAssTime
module.exports.escapeAss = escapeAss
module.exports.parseLrc = parseLrc

const execPromise = util.promisify(exec)
// Placeholder asli 'isisendiri' TIDAK dipakai. Key diambil dari env/config Furina.
const YONZ_KEY = process.env.YONZ_API_KEY || global.yonzApiKey || ''

// Binary ffmpeg: utamakan yang sudah dideklarasikan Furina, fallback ffmpeg sistem.
const FFMPEG_BIN = (() => {
    try {
        const inst = require('@ffmpeg-installer/ffmpeg')
        if (inst && inst.path && fs.existsSync(inst.path)) return inst.path
    } catch (e) {
        console.error('[LIRIKBRAT] @ffmpeg-installer/ffmpeg tidak tersedia:', e.message)
    }
    try {
        const staticBin = require('ffmpeg-static')
        if (staticBin && fs.existsSync(staticBin)) return staticBin
    } catch (e) {
        console.error('[LIRIKBRAT] ffmpeg-static tidak tersedia:', e.message)
    }
    return 'ffmpeg'
})()

function parseDuration(durStr) {
    if (!durStr) return 240
    const parts = String(durStr).split(':').map(Number)
    return parts.length === 2 ? parts[0] * 60 + parts[1] : 240
}

function toAssTime(sec) {
    const safe = Math.max(0, sec)
    const h = Math.floor(safe / 3600)
    const m = Math.floor((safe % 3600) / 60)
    const s = (safe % 60).toFixed(2).padStart(5, '0')
    return `${h}:${String(m).padStart(2, '0')}:${s}`
}

function escapeAss(str) {
    return str.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}')
}

function parseLrc(lrcText) {
    if (!lrcText) return []

    return lrcText
        .split('\n')
        .map(line => {
            const m = line.match(/\[(\d+):(\d+\.\d+)\]\s*(.*)/)
            if (!m) return null

            return {
                time: parseInt(m[1]) * 60 + parseFloat(m[2]),
                text: m[3].trim()
            }
        })
        .filter(x => x && x.text.length > 0)
}

async function askYonzGemini(promptText) {
    const urls = [
        `https://api.yonz.cloud/ai/gemini?apikey=${YONZ_KEY}&text=${encodeURIComponent(promptText)}`,
        `https://api.yonz.cloud/ai/gemini?apikey=${YONZ_KEY}&prompt=${encodeURIComponent(promptText)}`,
        `https://api.yonz.cloud/ai/gemini?apikey=${YONZ_KEY}&q=${encodeURIComponent(promptText)}`
    ]

    for (const u of urls) {
        try {
            const res = await fetch(u, { signal: AbortSignal.timeout(30000) }).then(r => r.json())

            const reply =
                res?.result ||
                res?.data?.response ||
                res?.data?.text ||
                res?.data ||
                res?.response ||
                res?.message

            if (res?.status && typeof reply === 'string' && reply.trim()) {
                return reply.trim()
            }
        } catch (e) {
            console.error('[LIRIKBRAT] askYonzGemini gagal satu endpoint:', e.message)
        }
    }

    return ''
}

async function generateLirikBrat(rawQuery, tmpDir = path.join(__dirname, '..', 'temp', 'lirikbrat')) {
    if (!YONZ_KEY) {
        throw new Error('YONZ_API_KEY belum diisi (env YONZ_API_KEY atau global.yonzApiKey di settings.js)')
    }

    if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true })
    }

    const [songQuery, customRange] = rawQuery.split('|').map(s => s.trim())

    const playUrl = `https://api.yonz.cloud/download/play?apikey=${YONZ_KEY}&query=${encodeURIComponent(songQuery)}`
    const playRes = await fetch(playUrl, { signal: AbortSignal.timeout(60000) }).then(r => r.json())

    if (!playRes?.status || !playRes?.data?.url) {
        throw new Error('Lagu tidak ditemukan di Yonz Play')
    }

    const {
        title,
        artist,
        duration: durText,
        url: audioUrl
    } = playRes.data

    const totalDur = parseDuration(durText)
    const mainArtist = artist.split(',')[0].trim()

    let cleanLyrics = ''
    let lrcItems = []

    try {
        const lirikUrl = `https://api.yonz.cloud/search/lirik?apikey=${YONZ_KEY}&title=${encodeURIComponent(title)}&artist=${encodeURIComponent(mainArtist)}`
        const lirikRes = await fetch(lirikUrl, { signal: AbortSignal.timeout(30000) }).then(r => r.json())
        cleanLyrics = lirikRes?.result?.lyrics || ''
    } catch (e) {
        console.error('[LIRIKBRAT] pencarian lirik Yonz gagal:', e.message)
    }

    try {
        const lrcUrl = `https://lrclib.net/api/search?track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(mainArtist)}`
        const lrcRes = await fetch(lrcUrl, { signal: AbortSignal.timeout(30000) }).then(r => r.json())

        const hit = Array.isArray(lrcRes)
            ? lrcRes.find(x => x.syncedLyrics)
            : null

        if (hit?.syncedLyrics) {
            lrcItems = parseLrc(hit.syncedLyrics)
        }
    } catch (e) {
        console.error('[LIRIKBRAT] pencarian LRC lrclib gagal:', e.message)
    }

    const lines = cleanLyrics
        ? cleanLyrics.split('\n').map(l => l.trim()).filter(Boolean)
        : lrcItems.map(l => l.text)

    if (!lines.length) {
        throw new Error('Lirik lagu tidak ditemukan di database')
    }

    const id = Date.now()
    const fullAudioPath = path.join(tmpDir, `${id}_full.mp3`)
    const assPath = path.join(tmpDir, `${id}.ass`)
    const outPath = path.join(tmpDir, `${id}.mp4`)

    const audioResponse = await fetch(audioUrl, { signal: AbortSignal.timeout(90000) })
    if (!audioResponse.ok) {
        throw new Error(`Download audio gagal: HTTP ${audioResponse.status}`)
    }
    const audioBuf = Buffer.from(
        await audioResponse.arrayBuffer()
    )
    if (audioBuf.length < 16 * 1024) {
        throw new Error('File audio hasil download kosong/terlalu kecil, kemungkinan halaman error')
    }

    fs.writeFileSync(fullAudioPath, audioBuf)

    let startTime = Math.floor(totalDur * 0.28)
    let duration = 30
    let startLineIdx = Math.floor(lines.length * 0.28)

    if (customRange) {
        const lowerCustom = customRange.toLowerCase()

        if (['awal', 'intro', 'start'].includes(lowerCustom)) {
            startTime = 0
            startLineIdx = 0
        } else if (customRange.includes('-')) {
            const [s, e] = customRange.split('-').map(t => {
                const [m, sec] = t.trim().split(':').map(Number)
                return m * 60 + (sec || 0)
            })

            startTime = Math.max(0, s)
            duration = Math.min(Math.max(e - s, 10), 45)
            startLineIdx = Math.floor((startTime / totalDur) * lines.length)
        } else {
            if (lrcItems.length > 0) {
                const foundIdx = lrcItems.findIndex(l =>
                    l.text.toLowerCase().includes(lowerCustom)
                )

                if (foundIdx !== -1) {
                    startTime = Math.max(0, lrcItems[foundIdx].time - 0.3)
                    startLineIdx = foundIdx
                }
            } else {
                const idx = lines.findIndex(l =>
                    l.toLowerCase().includes(lowerCustom)
                )

                if (idx !== -1) {
                    startLineIdx = idx
                    startTime = Math.max(
                        0,
                        Math.floor((idx / lines.length) * totalDur) - 1
                    )
                }
            }
        }
    } else {
        if (lrcItems.length > 0) {
            const numberedLrc = lrcItems
                .map((l, i) => `${i}|${l.time.toFixed(1)}|${l.text}`)
                .join('\n')

            const prompt = `Dari daftar lirik lagu "${title}" (${mainArtist}) format "index|detik|teks" berikut, pilih nomor index baris awal bagian REFF (chorus) pertama yang paling ikonik. Balas HANYA satu angka index saja tanpa teks lain:\n\n${numberedLrc}`

            const aiReply = await askYonzGemini(prompt)
            const matchNum = aiReply.match(/\d+/)

            if (matchNum) {
                const chosenIdx = parseInt(matchNum[0], 10)

                if (lrcItems[chosenIdx]) {
                    startTime = Math.max(0, lrcItems[chosenIdx].time - 0.3)
                    startLineIdx = chosenIdx
                }
            }
        } else {
            const numberedLines = lines
                .map((l, i) => `${i}: ${l}`)
                .join('\n')

            const prompt = `Lagu "${title}" oleh "${mainArtist}" berdurasi ${totalDur} detik. Cari nomor baris awal REFF pertama dan perkiraan detik mulainya. Balas HANYA format "baris|detik" contoh "11|52":\n\n${numberedLines}`

            const aiReply = await askYonzGemini(prompt)
            const pair = aiReply.match(/(\d+)\s*\|\s*(\d+)/)

            if (pair) {
                startLineIdx = Math.min(
                    lines.length - 1,
                    parseInt(pair[1], 10)
                )

                startTime = Math.min(
                    totalDur - 15,
                    parseInt(pair[2], 10)
                )
            } else {
                const freq = {}

                lines.forEach(l => {
                    const k = l.toLowerCase()
                    freq[k] = (freq[k] || 0) + 1
                })

                const repIdx = lines.findIndex(
                    l => freq[l.toLowerCase()] >= 2
                )

                if (repIdx !== -1) {
                    startLineIdx = repIdx
                    startTime = Math.floor((repIdx / lines.length) * totalDur)
                }
            }
        }
    }

    if (startTime + duration > totalDur) {
        startTime = Math.max(0, totalDur - duration)
    }

    let timedWords = []

    if (lrcItems.length > 0) {
        const activeLines = lrcItems.filter(
            l => l.time >= startTime - 0.4 &&
                l.time < startTime + duration
        )

        for (let i = 0; i < activeLines.length; i++) {
            const cur = activeLines[i]
            const next = activeLines[i + 1]

            const lineStart = Math.max(0, cur.time - startTime)

            const lineEnd = next
                ? Math.min(duration, next.time - startTime)
                : Math.min(duration, lineStart + 3.2)

            const lineWords = cur.text.split(/\s+/).filter(Boolean)

            const step = Math.max(
                0.18,
                (lineEnd - lineStart) / Math.max(1, lineWords.length)
            )

            lineWords.forEach((w, idx) => {
                const wStart = lineStart + idx * step

                if (wStart < duration) {
                    timedWords.push({
                        word: w,
                        start: wStart
                    })
                }
            })
        }
    }

    if (timedWords.length === 0) {
        const vocalLeadIn = startTime === 0 ? 10 : 0.5
        const sliceLines = lines.slice(startLineIdx, startLineIdx + 9)
        const allWords = sliceLines.join(' ').split(/\s+/).filter(Boolean)

        const usableTime = Math.max(10, duration - vocalLeadIn)
        const step = usableTime / Math.max(1, allWords.length)

        timedWords = allWords.map((w, i) => ({
            word: w,
            start: vocalLeadIn + i * step
        }))
    }

    const screens = []
    const WORDS_PER_SCREEN = 5

    for (let i = 0; i < timedWords.length; i += WORDS_PER_SCREEN) {
        const chunk = timedWords.slice(i, i + WORDS_PER_SCREEN)
        const nextChunk = timedWords[i + WORDS_PER_SCREEN]

        const screenEnd = nextChunk
            ? Math.min(duration, nextChunk.start)
            : duration

        screens.push({
            words: chunk,
            screenEnd
        })
    }

    const assHeader = `[Script Info]
ScriptType: v4.00+
PlayResX: 720
PlayResY: 720
WrapStyle: 1

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Brat,Arial,88,&H00000000,&H00000000,&H00FFFFFF,&H00000000,0,0,0,0,82,115,-2,0,1,0,0,4,55,55,40,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`

    const events = []

    for (const scr of screens) {
        for (let wIdx = 0; wIdx < scr.words.length; wIdx++) {
            const wStart = scr.words[wIdx].start

            const wEnd = wIdx + 1 < scr.words.length
                ? scr.words[wIdx + 1].start
                : scr.screenEnd

            if (wEnd <= wStart) continue

            const visibleWords = scr.words
                .slice(0, wIdx + 1)
                .map(w => w.word.trim().toLowerCase())

            const formattedLines = []

            for (let k = 0; k < visibleWords.length; k += 2) {
                formattedLines.push(
                    visibleWords.slice(k, k + 2).join('  ')
                )
            }

            const displayText = escapeAss(
                formattedLines.join('\\N')
            )

            events.push(
                `Dialogue: 0,${toAssTime(wStart)},${toAssTime(wEnd)},Brat,,0,0,0,,${displayText}`
            )
        }
    }

    fs.writeFileSync(assPath, assHeader + events.join('\n'))

    const gifPath = path.join(tmpDir, 'monkey.gif')
    // Path ASS harus di-escape untuk filter ffmpeg (titik dua, backslash, kutip)
    const assFilterPath = assPath.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'")
    let cmd = ''

    if (fs.existsSync(gifPath)) {
        cmd = `"${FFMPEG_BIN}" -y -f lavfi -i color=c=white:s=720x720:d=${duration} -ss ${startTime} -t ${duration} -i "${fullAudioPath}" -ignore_loop 0 -i "${gifPath}" -filter_complex "[0:v]ass='${assFilterPath}'[bg]; [2:v]scale=180:-1[gif]; [bg][gif]overlay=W-w-20:H-h-20:shortest=1[v]" -map "[v]" -map 1:a -c:v libx264 -preset fast -pix_fmt yuv420p -c:a aac -shortest "${outPath}"`
    } else {
        cmd = `"${FFMPEG_BIN}" -y -f lavfi -i color=c=white:s=720x720:d=${duration} -ss ${startTime} -t ${duration} -i "${fullAudioPath}" -vf "ass='${assFilterPath}'" -c:v libx264 -preset fast -pix_fmt yuv420p -c:a aac -shortest "${outPath}"`
    }

    try {
        await execPromise(cmd, { timeout: 180000, maxBuffer: 10 * 1024 * 1024 })
    } catch (e) {
        console.error('[LIRIKBRAT] FFmpeg gagal:', e.message)
        if (fs.existsSync(outPath)) fs.unlinkSync(outPath)
        throw new Error(`FFmpeg gagal membuat video Brat: ${e.message}`)
    } finally {
        ;[fullAudioPath, assPath].forEach(f => {
            if (fs.existsSync(f)) fs.unlinkSync(f)
        })
    }

    if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 1024) {
        throw new Error('Hasil render video Brat kosong')
    }

    return {
        outPath,
        title,
        artist,
        mode: customRange || 'Auto Reff (Gemini)'
    }
}
