'use strict'
/**
 * lib/codeku_commands.js — Adapter command WhatsApp Furina untuk source Codeku:
 *  - scrape/pixiv.js  (7630ec: search/download)  -> .pixiv / .pixivdl
 *  - scrape/vidgap.js (sz06td: download)         -> .vidgap
 *  - scrape/venice.js (487a56: models/chat/image)-> .venice / .veniceimg / .venicemodels
 * Implementasi scrape aslinya tidak diubah; file ini hanya menerjemahkan
 * pesan WhatsApp <-> fungsi scrape, memvalidasi media, dan mengirim hasilnya.
 */
const axios = require('axios')

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const MAX_MEDIA_BYTES = 90 * 1024 * 1024

async function react(conn, m, emoji) {
  try {
    await conn.sendMessage(m.chat, { react: { text: emoji, key: m.key } })
  } catch (e) {
    console.error('[CODEKU] gagal react:', e.message)
  }
}

function detectImageMime(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 100) return null
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg'
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp'
  if (buf.subarray(0, 3).toString() === 'GIF') return 'image/gif'
  return null
}

function isMp4(buf) {
  return Buffer.isBuffer(buf) && buf.length > 1024 && buf.subarray(4, 8).toString() === 'ftyp'
}

async function fetchBuffer(url, { timeout = 60000, headers = {} } = {}) {
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout,
    maxRedirects: 5,
    maxContentLength: MAX_MEDIA_BYTES,
    headers: { 'User-Agent': UA, Accept: '*/*', ...headers },
    validateStatus: s => s >= 200 && s < 300
  })
  const buf = Buffer.from(res.data)
  const ct = String(res.headers['content-type'] || '').toLowerCase()
  if (!buf.length || ct.includes('text/html')) {
    throw new Error('Respons bukan file media valid (kosong/halaman HTML)')
  }
  if (buf.length > MAX_MEDIA_BYTES) throw new Error('File terlalu besar untuk dikirim ke WhatsApp')
  return { buffer: buf, contentType: ct }
}

/* ============================ PIXIV (7630ec) ============================ */

async function handlePixiv({ conn, m, text, prefix, command, reply }) {
  const pixiv = require('../scrape/pixiv')
  const input = String(text || '').trim()

  if (!input) {
    return reply(
      `🎨 *PIXIV SEARCH & DOWNLOAD*\n\n` +
      `• ${prefix}pixiv <kata kunci> — cari artwork\n` +
      `• ${prefix}pixivdl <url/id artwork> — download artwork\n\n` +
      `Contoh:\n• ${prefix}pixiv hatsune miku\n• ${prefix}pixivdl https://www.pixiv.net/artworks/12345678`
    )
  }

  await react(conn, m, '⏳')
  try {
    const isDownload = command === 'pixivdl' || /pixiv\.net\/artworks\/\d+/.test(input) || /^\d{5,}$/.test(input)

    if (isDownload) {
      const res = await pixiv.download(input)
      if (!res.status) throw new Error(res.error || 'Pixiv download gagal')
      const art = res.result
      const images = Array.isArray(art.images) ? art.images.slice(0, 10) : []
      if (!images.length) throw new Error('Artwork tidak punya gambar yang bisa diunduh')

      let sent = 0
      for (const img of images) {
        const { buffer } = await fetchBuffer(img.url, { headers: { Referer: 'https://www.pixiv.net/' } })
        const mime = detectImageMime(buffer)
        if (!mime) {
          console.error('[PIXIV] gambar bukan format valid, dilewati:', img.url)
          continue
        }
        await conn.sendMessage(m.chat, {
          image: buffer,
          mimetype: mime,
          caption: sent === 0
            ? `🎨 *${art.title}*\n👤 ${art.author}\n❤️ ${art.likeCount} • 🔖 ${art.bookmarkCount} • 👁️ ${art.viewCount}\n🏷️ ${(art.tags || []).slice(0, 10).join(', ')}\n🔗 ${art.url}`
            : undefined
        }, { quoted: m })
        sent++
      }
      if (!sent) throw new Error('Semua gambar artwork gagal diunduh/divalidasi')
      await react(conn, m, '✅')
      return
    }

    // Mode aman secara default di command; fungsi scrape aslinya tetap mendukung safe/r18/all.
    const mode = /(?:^|\s)--all(?:\s|$)/.test(input) ? 'all' : 'safe'
    const query = input.replace(/(?:^|\s)--all(?:\s|$)/g, ' ').trim()
    const res = await pixiv.search(query, { mode, limit: 10 })
    if (!res.status) throw new Error(res.error || 'Pixiv search gagal')
    const items = Array.isArray(res.result) ? res.result : []
    if (!items.length) throw new Error(`Artwork "${query}" tidak ditemukan di Pixiv`)

    const first = items[0]
    let thumb = null
    try {
      const fetched = await fetchBuffer(first.image, { headers: { Referer: 'https://www.pixiv.net/' } })
      if (detectImageMime(fetched.buffer)) thumb = fetched.buffer
    } catch (e) {
      console.error('[PIXIV] thumbnail gagal diambil:', e.message)
    }

    const list = items.map((it, i) =>
      `${i + 1}. *${it.title}*\n   👤 ${it.author} • 📄 ${it.pageCount} halaman\n   🔗 ${it.url}\n   ⬇️ ${prefix}pixivdl ${it.id}`
    ).join('\n\n')
    const caption = `🎨 *Hasil Pixiv: "${query}"* (${res.total} total)\n\n${list}`

    if (thumb) {
      await conn.sendMessage(m.chat, { image: thumb, caption }, { quoted: m })
    } else {
      await reply(caption)
    }
    await react(conn, m, '✅')
  } catch (e) {
    console.error('[PIXIV]', e)
    await react(conn, m, '❌')
    await reply(`❌ Pixiv gagal: ${e.message}`)
  }
}

/* ============================ VIDGAP (sz06td) ============================ */

async function handleVidgap({ conn, m, text, prefix, reply }) {
  const input = String(text || '').trim()
  if (!/^https?:\/\/\S+$/i.test(input)) {
    return reply(
      `⬇️ *VIDGAP DOWNLOADER*\n\n` +
      `Contoh: ${prefix}vidgap https://vt.tiktok.com/xxxx/\n\n` +
      `Catatan: fitur ini memakai Playwright di server bot.`
    )
  }

  let vidgap
  try {
    // Lazy require: bila playwright belum terinstall, bot tetap jalan dan errornya jelas.
    vidgap = require('../scrape/vidgap')
  } catch (e) {
    console.error('[VIDGAP] dependency belum tersedia:', e.message)
    await react(conn, m, '❌')
    return reply(
      `❌ VidGap belum bisa jalan: dependency *playwright* belum terinstall di server.\n\n` +
      `Jalankan di folder bot:\n` +
      `npm install playwright\n` +
      `npx playwright install chromium`
    )
  }

  await react(conn, m, '⏳')
  try {
    const data = await vidgap.download(input)
    const links = Array.isArray(data?.links) ? data.links.filter(l => l && l.url) : []
    if (!links.length) throw new Error('VidGap tidak mengembalikan link download')

    const { buffer } = await fetchBuffer(links[0].url, { timeout: 120000 })
    if (!isMp4(buffer)) {
      // Bukan MP4 valid: jangan kirim sebagai video, kasih link aslinya saja.
      console.error('[VIDGAP] hasil download bukan MP4 valid, mengirim link saja')
      await reply(`⬇️ *${data.title || 'VidGap'}*\n\nFile hasil download bukan MP4 valid, ini link langsungnya:\n${links[0].url}`)
      await react(conn, m, '✅')
      return
    }

    await conn.sendMessage(m.chat, {
      video: buffer,
      mimetype: 'video/mp4',
      fileName: 'vidgap.mp4',
      caption: `⬇️ *${data.title || 'VidGap Downloader'}*`
    }, { quoted: m })
    await react(conn, m, '✅')
  } catch (e) {
    console.error('[VIDGAP]', e)
    await react(conn, m, '❌')
    await reply(`❌ VidGap gagal: ${e.message}`)
  }
}

/* ============================ VENICE (487a56) ============================ */

function veniceKey() {
  return process.env.VENICE_API_KEY || global.veniceApiKey || undefined
}

async function handleVenice({ conn, m, text, prefix, command, reply }) {
  const venice = require('../scrape/venice')
  const input = String(text || '').trim()

  try {
    if (command === 'venicemodels') {
      await react(conn, m, '⏳')
      const type = ['text', 'image', 'video', 'audio'].includes(input.toLowerCase()) ? input.toLowerCase() : undefined
      const res = await venice.models(type)
      const items = Array.isArray(res.data) ? res.data.slice(0, 30) : []
      if (!items.length) throw new Error('Daftar model Venice kosong')
      const list = items.map((it, i) => `${i + 1}. *${it.id}* (${it.type || type || '-'})`).join('\n')
      await reply(`🧠 *Model Venice${type ? ` (${type})` : ''}* — ${res.total} total\n\n${list}`)
      await react(conn, m, '✅')
      return
    }

    if (!input) {
      return reply(
        `🧠 *VENICE AI*\n\n` +
        `• ${prefix}venice <pertanyaan> — chat AI\n` +
        `• ${prefix}veniceimg <prompt> — buat gambar\n` +
        `• ${prefix}venicemodels [text|image|video|audio] — daftar model\n\n` +
        `Butuh API key: isi env *VENICE_API_KEY* atau *global.veniceApiKey* di settings.js.`
      )
    }

    if (!veniceKey()) {
      await react(conn, m, '❌')
      return reply(
        `❌ API key Venice belum diisi.\n\n` +
        `Isi environment variable *VENICE_API_KEY* atau *global.veniceApiKey* di settings.js, lalu restart bot. ` +
        `Daftar key di venice.ai/settings/api.`
      )
    }

    await react(conn, m, '⏳')

    if (command === 'veniceimg') {
      const res = await venice.image(input, undefined, veniceKey())
      const images = Array.isArray(res.images) ? res.images : []
      if (!images.length) throw new Error('Venice tidak mengembalikan gambar')
      const first = images[0]
      let buffer
      if (typeof first === 'string' && /^https?:\/\//.test(first)) {
        buffer = (await fetchBuffer(first, { timeout: 90000 })).buffer
      } else if (typeof first === 'string') {
        buffer = Buffer.from(first, 'base64')
      } else if (first && typeof first === 'object' && (first.url || first.b64_json)) {
        buffer = first.url
          ? (await fetchBuffer(first.url, { timeout: 90000 })).buffer
          : Buffer.from(first.b64_json, 'base64')
      }
      const mime = detectImageMime(buffer)
      if (!mime) throw new Error('Gambar Venice bukan format gambar valid')
      await conn.sendMessage(m.chat, {
        image: buffer,
        mimetype: mime,
        caption: `🧠 *Venice Image* (${res.model})\n${input}`
      }, { quoted: m })
      await react(conn, m, '✅')
      return
    }

    const res = await venice.chat(input, undefined, veniceKey())
    if (!res.result) throw new Error('Venice tidak mengembalikan jawaban')
    await reply(`🧠 *Venice AI* (${res.model})\n\n${res.result}`)
    await react(conn, m, '✅')
  } catch (e) {
    console.error('[VENICE]', e)
    await react(conn, m, '❌')
    await reply(`❌ Venice gagal: ${e.message}`)
  }
}

module.exports = { handlePixiv, handleVidgap, handleVenice }
