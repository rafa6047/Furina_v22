/**
 * lib/play_service.js — Reliable YouTube Search & Audio/Video Downloader for Furina MD
 * - Provider utama (baru): scrape/youtube-codeku.js (Codeku 4cn70c,
 *   search Innertube youtube.com + downloader cnv/y2mate) untuk
 *   .play, .ytmp3, .ytmp4, dan .ytsearch. Provider lama tetap fallback.
 * - Supports both song titles and YouTube URLs (youtube.com, youtu.be, music.youtube.com, shorts)
 * - Evaluates existing Savetube + Invidious + verified Azbry fallback
 * - Validates real audio/video magic bytes (never sends HTML error pages or 0-byte files)
 * - Auto-converts non-MP3 streams to WhatsApp-compatible audio/mpeg via ffmpeg-static / @ffmpeg-installer/ffmpeg
 * - Strict timeouts & temp file cleanup inside FURINA UPDATE V19/temp/
 */
'use strict'

const axios = require('axios')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { execFile } = require('child_process')
const { promisify } = require('util')
const yts = require('yt-search')

const execFileAsync = promisify(execFile)
const TEMP_DIR = path.resolve(__dirname, '..', 'temp')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

let ffmpegBin = 'ffmpeg'
try {
  const inst = require('@ffmpeg-installer/ffmpeg')
  if (inst && inst.path && fs.existsSync(inst.path)) ffmpegBin = inst.path
} catch {}
if (ffmpegBin === 'ffmpeg') {
  try {
    const fsBin = require('ffmpeg-static')
    if (fsBin && fs.existsSync(fsBin)) ffmpegBin = fsBin
  } catch {}
}

function ensureTempDir() {
  if (!fs.existsSync(TEMP_DIR)) fs.mkdirSync(TEMP_DIR, { recursive: true })
}

function extractVideoId(input) {
  const str = String(input || '').trim()
  const m = str.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i)
  return m ? m[1] : null
}

function isYoutubeUrl(input) {
  return Boolean(extractVideoId(input))
}

function formatViews(n) {
  if (typeof n === 'string') return n || '0'
  const num = Number(n) || 0
  if (num >= 1e6) return (num / 1e6).toFixed(1) + 'M'
  if (num >= 1e3) return (num / 1e3).toFixed(1) + 'K'
  return String(num)
}

async function searchYoutube(query) {
  const q = String(query || '').trim()
  if (!q) throw new Error('Judul lagu atau URL YouTube kosong')

  const videoId = extractVideoId(q)
  if (videoId) {
    try {
      const info = await yts({ videoId })
      if (info && info.title) {
        return {
          videoId: info.videoId || videoId,
          title: info.title,
          url: info.url || `https://www.youtube.com/watch?v=${videoId}`,
          thumbnail: info.thumbnail || info.image || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          duration: info.timestamp || info.duration?.timestamp || '-',
          seconds: Number(info.seconds || info.duration?.seconds || 0),
          views: formatViews(info.views),
          author: info.author?.name || 'YouTube'
        }
      }
    } catch {}
    return {
      videoId,
      title: `YouTube Video (${videoId})`,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      duration: '-',
      seconds: 0,
      views: '-',
      author: 'YouTube'
    }
  }

  // Provider utama: YouTube search Codeku (Innertube). Fallback yt-search di bawah.
  try {
    const list = await searchYoutubeList(q, 1)
    if (list.length) return list[0]
  } catch (e) {
    console.error('[PLAY] search Codeku gagal, fallback yt-search:', e.message)
  }

  const res = await yts(q)
  const vid = res?.videos?.[0]
  if (!vid) throw new Error(`Lagu "${q}" tidak ditemukan di YouTube.`)
  return {
    videoId: vid.videoId || extractVideoId(vid.url) || '',
    title: vid.title || q,
    url: vid.url,
    thumbnail: vid.thumbnail || vid.image || '',
    duration: vid.timestamp || vid.duration?.timestamp || '-',
    seconds: Number(vid.seconds || vid.duration?.seconds || 0),
    views: formatViews(vid.views),
    author: vid.author?.name || 'YouTube'
  }
}

async function searchYoutubeList(query, limit = 10) {
  const q = String(query || '').trim()
  if (!q) throw new Error('Kata kunci pencarian YouTube kosong')
  const ytCodeku = require('../scrape/youtube-codeku')
  const data = await ytCodeku.search(q)
  const results = Array.isArray(data?.results) ? data.results : []
  return results.slice(0, Math.max(1, limit)).map(v => ({
    videoId: v.videoId || extractVideoId(v.url) || '',
    title: v.title || q,
    url: v.url || `https://www.youtube.com/watch?v=${v.videoId}`,
    thumbnail: v.thumbnail || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
    duration: v.duration || '-',
    seconds: 0,
    views: v.views || '-',
    author: v.channel?.name || 'YouTube',
    published: v.published || ''
  }))
}

function detectAudioFormat(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 1024) return null
  if (buf.subarray(0, 3).toString() === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) {
    return { ext: 'mp3', mime: 'audio/mpeg' }
  }
  if (buf.subarray(4, 8).toString() === 'ftyp') return { ext: 'm4a', mime: 'audio/mp4' }
  if (buf.subarray(0, 4).toString() === 'OggS') return { ext: 'ogg', mime: 'audio/ogg' }
  if (buf.subarray(0, 4).toString() === 'RIFF') return { ext: 'wav', mime: 'audio/wav' }
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { ext: 'webm', mime: 'audio/webm' }
  }
  return null
}

async function downloadAndValidateAudio(url, extraHeaders = {}) {
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 90000,
    maxRedirects: 5,
    maxContentLength: 60 * 1024 * 1024,
    headers: { 'User-Agent': UA, Accept: '*/*', ...extraHeaders },
    validateStatus: (s) => s >= 200 && s < 300
  })
  const buf = Buffer.from(res.data)
  const ct = String(res.headers['content-type'] || '').toLowerCase()
  if (buf.length < 16 * 1024 || ct.includes('text/html') || ct.includes('application/json')) {
    throw new Error('Respons bukan file audio valid (kosong/HTML)')
  }
  const detected = detectAudioFormat(buf)
  if (!detected && !ct.startsWith('audio/')) {
    throw new Error('Format audio tidak dikenali')
  }
  return {
    buffer: buf,
    ext: detected?.ext || 'mp3',
    mimetype: detected?.mime || 'audio/mpeg'
  }
}

async function convertBufferToMp3(buffer, inExt = 'webm', bitrate = '128k') {
  ensureTempDir()
  const id = crypto.randomBytes(6).toString('hex')
  const safeExt = String(inExt || 'webm').replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'webm'
  const inFile = path.join(TEMP_DIR, `play_in_${id}.${safeExt}`)
  const outFile = path.join(TEMP_DIR, `play_out_${id}.mp3`)
  try {
    fs.writeFileSync(inFile, buffer)
    await execFileAsync(ffmpegBin, [
      '-y', '-i', inFile,
      '-vn', '-c:a', 'libmp3lame', '-b:a', bitrate, '-ar', '44100',
      outFile
    ], { timeout: 90000 })
    const out = fs.readFileSync(outFile)
    if (out.length < 8 * 1024) throw new Error('Hasil konversi MP3 kosong')
    return out
  } finally {
    try { fs.unlinkSync(inFile) } catch {}
    try { fs.unlinkSync(outFile) } catch {}
  }
}

function findUrlInObject(data, depth = 0) {
  if (!data || depth > 6) return null
  if (typeof data === 'string') {
    return /^https?:\/\/.+/i.test(data) ? data : null
  }
  if (Array.isArray(data)) {
    for (const item of data) {
      const f = findUrlInObject(item, depth + 1)
      if (f) return f
    }
    return null
  }
  if (typeof data !== 'object') return null
  for (const key of ['downloadUrl', 'download', 'audioUrl', 'audio_url', 'mp3', 'url', 'link']) {
    if (data[key]) {
      const f = findUrlInObject(data[key], depth + 1)
      if (f) return f
    }
  }
  for (const val of Object.values(data)) {
    const f = findUrlInObject(val, depth + 1)
    if (f) return f
  }
  return null
}

function normalizeAudioQuality(q) {
  const num = String(q || '128').replace(/[^0-9]/g, '')
  if (['64', '96', '128', '192', '256', '320'].includes(num)) return num
  return '128'
}

// Provider utama (baru): YouTube downloader Codeku (cnv/y2mate), satu format saja
// memakai getKey()+convert() dari scrape/youtube-codeku.js.
async function tryCodekuAudio(url, quality = '128') {
  const ytCodeku = require('../scrape/youtube-codeku')
  const videoId = ytCodeku.extractVideoId(url) || extractVideoId(url)
  if (!videoId) throw new Error('Video ID YouTube tidak valid')
  const bitrate = [320, 256, 128].includes(Number(quality)) ? Number(quality) : 128
  const key = await ytCodeku.getKey(videoId)
  if (!key) throw new Error('Codeku/cnv tidak mengembalikan kunci konverter')
  const { url: dlUrl } = await ytCodeku.convert(key, videoId, 'mp3', 720, bitrate)
  if (!dlUrl) throw new Error('Codeku/cnv tidak mengembalikan URL audio')
  return await downloadAndValidateAudio(dlUrl)
}

// Provider 1: Existing Savetube + Invidious (repaired_scrapers)
async function tryRepairedScraperAudio(url, quality = '128') {
  const { scrapeYtmp3 } = require('../scrape/repaired_scrapers')
  const q = normalizeAudioQuality(quality)
  const res = await scrapeYtmp3(url, q)
  if (!res?.downloadUrl) throw new Error('Savetube/Invidious tidak mengembalikan URL audio')
  return await downloadAndValidateAudio(res.downloadUrl)
}

// Provider 2: Verified Azbry ytplay2 (from Mornye play.js)
async function tryAzbryAudio(url) {
  const { data } = await axios.get('https://api.azbry.com/api/download/ytplay2', {
    params: { q: url },
    timeout: 60000,
    headers: { 'User-Agent': UA }
  })
  if (data?.status === false) throw new Error(data.message || 'Azbry API error')
  const dlUrl = findUrlInObject(data)
  if (!dlUrl) throw new Error('Azbry tidak mengembalikan URL audio')
  return await downloadAndValidateAudio(dlUrl)
}

// Provider 3: Existing ytconvert.org with bounded polling (never infinite!)
async function tryYtConvertAudio(url, bitrate = '128k') {
  const headers = {
    'User-Agent': UA,
    'Content-Type': 'application/json',
    Origin: 'https://ytconvert.org',
    Referer: 'https://ytconvert.org/'
  }
  const init = await axios.post('https://hub.ytconvert.org/api/download', {
    url,
    os: 'linux',
    output: { type: 'audio', format: 'mp3', bitrate }
  }, { headers, timeout: 30000 })

  const statusUrl = init.data?.statusUrl
  if (!statusUrl) throw new Error('ytconvert gagal inisialisasi')

  for (let i = 0; i < 25; i++) {
    await new Promise(r => setTimeout(r, 2000))
    const st = await axios.get(statusUrl, { headers, timeout: 15000 })
    if (st.data?.status === 'completed' && st.data?.downloadUrl) {
      return await downloadAndValidateAudio(st.data.downloadUrl)
    }
    if (st.data?.status === 'failed' || st.data?.status === 'error') {
      throw new Error(st.data.message || 'ytconvert gagal')
    }
  }
  throw new Error('ytconvert polling timeout')
}

async function downloadAudio(queryOrUrl, options = {}) {
  const quality = normalizeAudioQuality(options.quality || '128')
  const meta = await searchYoutube(queryOrUrl)
  const errors = []

  const providers = [
    ['Codeku/YouTube', () => tryCodekuAudio(meta.url, quality)],
    ['Savetube/Invidious', () => tryRepairedScraperAudio(meta.url, quality)],
    ['Azbry', () => tryAzbryAudio(meta.url)],
    ['YTConvert', () => tryYtConvertAudio(meta.url, `${quality}k`)]
  ]

  for (const [name, fn] of providers) {
    try {
      const dl = await fn()
      let buffer = dl.buffer
      let mimetype = dl.mimetype

      // Ensure WhatsApp-compatible audio/mpeg if source is webm/ogg/m4a
      if (dl.ext !== 'mp3') {
        try {
          buffer = await convertBufferToMp3(dl.buffer, dl.ext, `${quality}k`)
          mimetype = 'audio/mpeg'
        } catch {}
      }

      const safeTitle = meta.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 90)
      return {
        meta,
        buffer,
        mimetype: mimetype === 'audio/mpeg' ? 'audio/mpeg' : mimetype,
        fileName: `${safeTitle}.${mimetype === 'audio/mpeg' ? 'mp3' : dl.ext}`,
        provider: name
      }
    } catch (e) {
      errors.push(`${name}: ${e.message}`)
      console.error(`[PLAY] provider audio ${name} gagal:`, e.message)
    }
  }

  throw new Error(`Gagal mengunduh audio (${errors.join(' | ')})`)
}

function detectVideoFormat(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16 * 1024) return null
  if (buf.subarray(4, 8).toString() === 'ftyp') return { ext: 'mp4', mime: 'video/mp4' }
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { ext: 'webm', mime: 'video/webm' }
  }
  return null
}

async function downloadAndValidateVideo(url, extraHeaders = {}) {
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 180000,
    maxRedirects: 5,
    maxContentLength: 100 * 1024 * 1024,
    headers: { 'User-Agent': UA, Accept: '*/*', ...extraHeaders },
    validateStatus: (st) => st >= 200 && st < 300
  })
  const buf = Buffer.from(res.data)
  const ct = String(res.headers['content-type'] || '').toLowerCase()
  if (buf.length < 16 * 1024 || ct.includes('text/html') || ct.includes('application/json')) {
    throw new Error('Respons bukan file video valid (kosong/HTML)')
  }
  const detected = detectVideoFormat(buf)
  if (!detected) throw new Error('Format video tidak dikenali (bukan MP4/WebM valid)')
  return { buffer: buf, ext: detected.ext, mimetype: detected.mime }
}

// Remux ke MP4 faststart supaya bisa diputar di WhatsApp; bila gagal, buffer asli dipakai.
async function remuxToFaststartMp4(buffer, inExt = 'mp4') {
  ensureTempDir()
  const id = crypto.randomBytes(6).toString('hex')
  const safeExt = String(inExt || 'mp4').replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'mp4'
  const inFile = path.join(TEMP_DIR, `ytmp4_in_${id}.${safeExt}`)
  const outFile = path.join(TEMP_DIR, `ytmp4_out_${id}.mp4`)
  try {
    fs.writeFileSync(inFile, buffer)
    await execFileAsync(ffmpegBin, [
      '-y', '-i', inFile,
      '-c', 'copy', '-movflags', '+faststart',
      outFile
    ], { timeout: 120000 })
    const out = fs.readFileSync(outFile)
    if (!detectVideoFormat(out)) throw new Error('Hasil remux MP4 tidak valid')
    return out
  } finally {
    try { fs.unlinkSync(inFile) } catch {}
    try { fs.unlinkSync(outFile) } catch {}
  }
}

const VIDEO_QUALITIES = [1080, 720, 360, 240, 144]

function normalizeVideoQuality(q) {
  const num = Number(String(q || '360').replace(/[^0-9]/g, ''))
  if (VIDEO_QUALITIES.includes(num)) return num
  if (num === 480) return 360 // converter Codeku tidak menyediakan 480p
  if (num > 720) return 1080
  if (num > 360) return 720
  if (num > 240) return 360
  if (num > 144) return 240
  return 144
}

// Provider utama video: Codeku/cnv. Fallback: fitur/youtubedl lama.
async function tryCodekuVideo(url, quality) {
  const ytCodeku = require('../scrape/youtube-codeku')
  const videoId = ytCodeku.extractVideoId(url) || extractVideoId(url)
  if (!videoId) throw new Error('Video ID YouTube tidak valid')
  const key = await ytCodeku.getKey(videoId)
  if (!key) throw new Error('Codeku/cnv tidak mengembalikan kunci konverter')
  const { url: dlUrl } = await ytCodeku.convert(key, videoId, 'mp4', quality, 128)
  if (!dlUrl) throw new Error(`Codeku/cnv tidak mengembalikan URL video ${quality}p`)
  return await downloadAndValidateVideo(dlUrl)
}

async function tryLegacyVideo(url, quality) {
  const { ytmp4 } = require('../fitur/youtubedl')
  // Batas waktu: provider lama bisa menggantung lama bila instance-nya mati.
  const res = await Promise.race([
    ytmp4(url, String(quality)),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Downloader lama timeout 90 detik')), 90000))
  ])
  if (!res || !res.downloadUrl) throw new Error('Downloader lama tidak mengembalikan URL video')
  const dl = await downloadAndValidateVideo(res.downloadUrl)
  return { ...dl, legacyTitle: res.title || '' }
}

async function downloadVideo(queryOrUrl, options = {}) {
  const quality = normalizeVideoQuality(options.quality || '360')
  const meta = await searchYoutube(queryOrUrl)
  const errors = []

  const providers = [
    ['Codeku/YouTube', () => tryCodekuVideo(meta.url, quality)],
    ['Legacy/youtubedl', () => tryLegacyVideo(meta.url, quality)]
  ]

  for (const [name, fn] of providers) {
    try {
      const dl = await fn()
      let buffer = dl.buffer
      let mimetype = dl.mimetype
      // WhatsApp paling aman dengan MP4 faststart (h264/aac dari converter).
      try {
        buffer = await remuxToFaststartMp4(dl.buffer, dl.ext)
        mimetype = 'video/mp4'
      } catch (e) {
        console.error('[YTMP4] remux faststart gagal, memakai buffer asli:', e.message)
        if (mimetype !== 'video/mp4') throw new Error('Video bukan MP4 dan remux gagal')
      }
      if (!detectVideoFormat(buffer)) throw new Error('Buffer video final tidak valid')
      const safeTitle = String(dl.legacyTitle || meta.title).replace(/[\\/:*?"<>|]/g, '_').slice(0, 90)
      return {
        meta,
        buffer,
        mimetype: 'video/mp4',
        fileName: `${safeTitle}.mp4`,
        quality,
        provider: name
      }
    } catch (e) {
      errors.push(`${name}: ${e.message}`)
      console.error(`[YTMP4] provider ${name} gagal:`, e.message)
    }
  }

  throw new Error(`Gagal mengunduh video (${errors.join(' | ')})`)
}

async function fetchThumbnailSafe(url) {
  if (!url) return null
  try {
    const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 15000, headers: { 'User-Agent': UA } })
    const buf = Buffer.from(res.data)
    return buf.length > 500 ? buf : null
  } catch {
    return null
  }
}

module.exports = {
  extractVideoId,
  isYoutubeUrl,
  searchYoutube,
  detectAudioFormat,
  downloadAndValidateAudio,
  convertBufferToMp3,
  normalizeAudioQuality,
  downloadAudio,
  searchYoutubeList,
  detectVideoFormat,
  downloadAndValidateVideo,
  normalizeVideoQuality,
  downloadVideo,
  fetchThumbnailSafe
}
