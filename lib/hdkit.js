/**
 * lib/hdkit.js — Real AI Image Upscaler & HD Video Enhancer for Furina MD
 * Adapted from SC Mornye (assets/lib/hdkit.js) with:
 * - Dynamic iLoveIMG token + task extraction (fixes hardcoded expired task bug)
 * - Multi-provider AI upscale chain: iLoveIMG -> ImgLarger -> Izuka -> Nexadev -> Remini -> Izuka-Unblur
 * - Strict resolution validation (must genuinely upscale pixels, not fake metadata)
 * - Graceful Jimp/FFmpeg fallback if native `sharp` binding is unavailable on host
 * - HD Video pipeline: Nexray -> Faa API with ffprobe aspect-ratio verification + local FFmpeg Lanczos/hqdn3d/unsharp
 * - All temp files anchored strictly inside FURINA UPDATE V19/temp/ and cleaned in finally blocks
 */
'use strict'

const axios = require('axios')
const FormData = require('form-data')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')

const TEMP_DIR = path.resolve(__dirname, '..', 'temp')
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const MAX_SIDE = 4096

function ensureTempDir() {
  if (!fs.existsSync(TEMP_DIR)) fs.mkdirSync(TEMP_DIR, { recursive: true })
}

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

let _sharp = undefined
function getSharp() {
  if (_sharp === undefined) {
    try {
      _sharp = require('sharp')
    } catch {
      _sharp = null
    }
  }
  return _sharp
}

let _jimp = undefined
function getJimp() {
  if (_jimp === undefined) {
    try {
      _jimp = require('jimp')
    } catch {
      _jimp = null
    }
  }
  return _jimp
}

const withTimeout = (p, ms, label) =>
  Promise.race([
    p,
    new Promise((_, rej) => setTimeout(() => rej(new Error(`${label}: timeout ${Math.round(ms / 1000)}s`)), ms))
  ])
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function tmpFile(ext) {
  ensureTempDir()
  return path.join(TEMP_DIR, `hdkit_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`)
}

function runCmd(cmd, args, { timeout = 300000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => { err = (err + d).slice(-1000) })
    const t = setTimeout(() => {
      try { p.kill('SIGKILL') } catch {}
      reject(new Error(`${cmd} timeout (${Math.round(timeout / 1000)}s)`))
    }, timeout)
    p.on('error', (e) => { clearTimeout(t); reject(e) })
    p.on('close', (c) => {
      clearTimeout(t)
      if (c === 0) resolve(out)
      else reject(new Error(`${cmd} exit ${c}: ${err.trim().split('\n').slice(-3).join(' | ')}`))
    })
  })
}

// ========================================================================= UPLOAD HELPER
async function uploadBuffer(buffer, name = `furina-${Date.now()}.bin`) {
  try {
    const form = new FormData()
    form.append('reqtype', 'fileupload')
    form.append('fileToUpload', buffer, { filename: name })
    const res = await axios.post('https://catbox.moe/user/api.php', form, {
      headers: { ...form.getHeaders(), 'User-Agent': UA },
      timeout: 60000,
      maxBodyLength: Infinity
    })
    const out = String(res.data || '').trim()
    if (/^https?:\/\//.test(out)) return out
  } catch {}

  try {
    const form = new FormData()
    form.append('files[]', buffer, { filename: name })
    const res = await axios.post('https://uguu.se/upload', form, {
      headers: { ...form.getHeaders(), 'User-Agent': UA },
      timeout: 60000,
      maxBodyLength: Infinity
    })
    const u = res.data?.files?.[0]?.url
    if (u && /^https?:\/\//.test(u)) return u
  } catch {}

  try {
    const form = new FormData()
    form.append('file', buffer, { filename: name })
    const res = await axios.post('https://tmpfiles.org/api/v1/upload', form, {
      headers: { ...form.getHeaders(), 'User-Agent': UA },
      timeout: 60000,
      maxBodyLength: Infinity
    })
    const rawUrl = res.data?.data?.url
    if (rawUrl) return rawUrl.replace('tmpfiles.org/', 'tmpfiles.org/dl/')
  } catch {}

  return ''
}

// ========================================================================= IMAGE UTILS
function detectImageMagic(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png'
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg'
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp'
  if (buf.toString('ascii', 0, 3) === 'GIF') return 'gif'
  return null
}

async function imageInfo(buf) {
  const fmt = detectImageMagic(buf)
  if (!fmt) throw new Error('bukan buffer gambar valid')

  const sharp = getSharp()
  if (sharp) {
    const m = await sharp(buf, { failOn: 'none' }).metadata()
    if (m.width && m.height) return { w: m.width, h: m.height, hasAlpha: !!m.hasAlpha, format: m.format || fmt }
  }

  const Jimp = getJimp()
  if (Jimp && fmt !== 'webp') {
    const img = await Jimp.read(buf)
    if (img.bitmap.width && img.bitmap.height) {
      return { w: img.bitmap.width, h: img.bitmap.height, hasAlpha: fmt === 'png', format: fmt }
    }
  }

  // Fallback: probe via ffprobe
  const f = tmpFile(fmt)
  try {
    fs.writeFileSync(f, buf)
    const raw = await runCmd('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', f], { timeout: 15000 })
    const j = JSON.parse(raw || '{}')
    const s = (j.streams || [])[0]
    if (s && s.width && s.height) return { w: s.width, h: s.height, hasAlpha: fmt === 'png' || fmt === 'webp', format: fmt }
  } finally {
    try { fs.unlinkSync(f) } catch {}
  }

  throw new Error('gagal membaca dimensi gambar')
}

async function prepareImage(buf) {
  const info = await imageInfo(buf)
  const sharp = getSharp()
  if (sharp) {
    let s = sharp(buf, { failOn: 'none' }).rotate().toColourspace('srgb')
    if (info.hasAlpha) s = s.flatten({ background: '#ffffff' })
    return s.png().toBuffer()
  }
  if (info.format === 'jpeg' || info.format === 'png') return buf
  // Convert webp/gif to png via ffmpeg
  const inF = tmpFile(info.format)
  const outF = tmpFile('png')
  try {
    fs.writeFileSync(inF, buf)
    await runCmd(ffmpegBin, ['-y', '-i', inF, '-frames:v', '1', outF], { timeout: 30000 })
    return fs.readFileSync(outF)
  } finally {
    try { fs.unlinkSync(inF) } catch {}
    try { fs.unlinkSync(outF) } catch {}
  }
}

async function finalizeJpeg(buf) {
  const sharp = getSharp()
  if (sharp) {
    return sharp(buf).jpeg({ quality: 95, chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer()
  }
  const fmt = detectImageMagic(buf)
  if (fmt === 'jpeg') return buf
  const Jimp = getJimp()
  if (Jimp && fmt !== 'webp') {
    const img = await Jimp.read(buf)
    return img.quality(95).getBufferAsync(Jimp.MIME_JPEG)
  }
  return buf
}

// Local multi-stage enhancement fallback (honestly labeled as 'lokal')
async function localEnhance(input, scale = 2) {
  const src = await prepareImage(input)
  const { w, h } = await imageInfo(src)
  const want = Math.max(1, Math.min(4, Number(scale) || 2))
  let f = Math.min(want, MAX_SIDE / Math.max(w, h))
  if (f < 1) f = 1
  const W = Math.round(w * f)
  const H = Math.round(h * f)

  const sharp = getSharp()
  if (sharp) {
    let pre = sharp(src)
    if (Math.min(w, h) < 1500) pre = pre.median(3)
    const clean = await pre.png().toBuffer()
    let big = clean
    if (f > 2) {
      const mid = await sharp(clean).resize(Math.round(w * 2), Math.round(h * 2), { kernel: 'lanczos3' }).png().toBuffer()
      big = await sharp(mid).resize(W, H, { kernel: 'lanczos3' }).png().toBuffer()
    } else if (f > 1) {
      big = await sharp(clean).resize(W, H, { kernel: 'lanczos3' }).png().toBuffer()
    }
    const tile = Math.max(8, Math.min(W, H, Math.round(Math.max(W, H) / 10)))
    const detail = await sharp(big)
      .clahe({ width: tile, height: tile, maxSlope: 2 })
      .modulate({ saturation: 1.08 })
      .sharpen({ sigma: 0.7, m1: 0.6, m2: 1.6, x1: 2, y2: 12, y3: 22 })
      .sharpen({ sigma: 1.6, m1: 0.4, m2: 1.2, x1: 3, y2: 8, y3: 16 })
      .png()
      .toBuffer()
    return finalizeJpeg(detail)
  }

  // FFmpeg Lanczos + hqdn3d + unsharp fallback when sharp binary is missing
  const inF = tmpFile('png')
  const outF = tmpFile('jpg')
  try {
    fs.writeFileSync(inF, src)
    const vf = `hqdn3d=1.2:1.0:4:4,scale=${W}:${H}:flags=lanczos,unsharp=5:5:0.85:5:5:0.0,eq=contrast=1.03:saturation=1.06`
    await runCmd(ffmpegBin, ['-y', '-i', inF, '-vf', vf, '-q:v', '2', outF], { timeout: 60000 })
    return fs.readFileSync(outF)
  } finally {
    try { fs.unlinkSync(inF) } catch {}
    try { fs.unlinkSync(outF) } catch {}
  }
}

// ========================================================================= ONLINE AI IMAGE UPSCALERS
const ILOVE_SERVERS = ['api1g', 'api2g', 'api3g', 'api8g', 'api9g', 'api10g', 'api11g', 'api12g', 'api15g', 'api16g']

async function iloveimg(buffer, scale) {
  const pageRes = await axios.get('https://www.iloveimg.com/upscale-image', {
    headers: { 'User-Agent': UA },
    timeout: 20000
  })
  const page = String(pageRes.data || '')
  const cfgMatch = /ilovepdfConfig\s*=\s*(\{[\s\S]*?\});/.exec(page)
  const csrfMatch = /<meta[^>]+name="csrf-token"[^>]+content="([^"]+)"/.exec(page) ||
    /<meta[^>]+content="([^"]+)"[^>]+name="csrf-token"/.exec(page)
  const taskMatch = /"taskId"\s*:\s*"([^"]+)"/.exec(page) ||
    /taskId\s*=\s*['"]([^'"]+)['"]/.exec(page) ||
    /name="task"\s+value="([^"]+)"/.exec(page)

  if (!cfgMatch) throw new Error('iLoveIMG: token tidak ditemukan')
  const cfgObj = JSON.parse(cfgMatch[1])
  const token = cfgObj.token
  const taskId = taskMatch?.[1] || cfgObj.taskId
  if (!token || !taskId) throw new Error('iLoveIMG: token/task dinamis tidak tersedia')

  const server = ILOVE_SERVERS[Math.floor(Math.random() * ILOVE_SERVERS.length)]
  const headers = {
    Authorization: 'Bearer ' + token,
    Origin: 'https://www.iloveimg.com',
    Referer: 'https://www.iloveimg.com/upscale-image',
    Cookie: csrfMatch ? '_csrf=' + csrfMatch[1] : '',
    'User-Agent': UA
  }

  const up = new FormData()
  up.append('name', 'image.jpg')
  up.append('chunk', '0')
  up.append('chunks', '1')
  up.append('task', taskId)
  up.append('preview', '1')
  up.append('file', buffer, 'image.jpg')
  const uploaded = (await axios.post(`https://${server}.iloveimg.com/v1/upload`, up, {
    headers: { ...headers, ...up.getHeaders() },
    timeout: 45000,
    maxBodyLength: Infinity
  })).data
  if (!uploaded?.server_filename) throw new Error('iLoveIMG: upload gagal')

  const form = new FormData()
  form.append('task', taskId)
  form.append('server_filename', uploaded.server_filename)
  form.append('scale', String(scale >= 4 ? 4 : 2))
  const res = await axios.post(`https://${server}.iloveimg.com/v1/upscale`, form, {
    headers: { ...headers, ...form.getHeaders() },
    responseType: 'arraybuffer',
    timeout: 60000,
    maxBodyLength: Infinity
  })
  return Buffer.from(res.data)
}

async function imglarger(buffer, scale) {
  const base = { Origin: 'https://imgupscaler.com', Referer: 'https://imgupscaler.com/', 'User-Agent': UA }
  const form = new FormData()
  form.append('myfile', buffer, { filename: 'upload.png', contentType: 'image/png' })
  form.append('scaleRadio', String(scale >= 4 ? 4 : 2))
  const up = (await axios.post('https://get1.imglarger.com/api/UpscalerNew/UploadNew', form, {
    headers: { ...form.getHeaders(), ...base },
    timeout: 45000,
    maxBodyLength: Infinity
  })).data
  const code = up?.data?.code
  if (up?.code !== 200 || !code) throw new Error('ImgLarger: upload gagal')

  for (let i = 0; i < 15; i++) {
    const st = (await axios.post('https://get1.imglarger.com/api/UpscalerNew/CheckStatusNew',
      { code, scaleRadio: scale >= 4 ? 4 : 2 },
      { headers: { 'Content-Type': 'application/json', ...base }, timeout: 25000 }
    )).data
    if (st?.code === 200 && st.data?.status === 'success') {
      const url = st.data.downloadUrls?.[0]
      if (!url) break
      const dl = await axios.get(url, { responseType: 'arraybuffer', timeout: 45000, headers: { 'User-Agent': UA } })
      return Buffer.from(dl.data)
    }
    if (st?.data?.status === 'failed' || st?.data?.status === 'error') throw new Error('ImgLarger: proses gagal')
    await sleep(3500)
  }
  throw new Error('ImgLarger: timeout')
}

async function izukaImglarger(buffer, scale) {
  const form = new FormData()
  form.append('image', buffer, { filename: 'image.jpg', contentType: 'image/jpeg' })
  form.append('type', 'upscale')
  form.append('scale', String(scale >= 4 ? 4 : 2))
  const d = (await axios.post('https://my.izuka-api.xyz/api/tools/imglarger', form, {
    headers: form.getHeaders(),
    timeout: 50000,
    maxBodyLength: Infinity
  })).data
  if (!d || !d.status || !d.result) throw new Error('Izuka: respons kosong')
  return Buffer.from((await axios.get(String(d.result), { responseType: 'arraybuffer', timeout: 45000 })).data)
}

async function nexadev(buffer, scale) {
  const link = await uploadBuffer(buffer, `hd-${Date.now()}.jpg`)
  if (!/^https?:\/\//.test(link)) throw new Error('Nexadev: upload gagal')
  const r = await axios.get(`https://api.nexadev.my.id/api/upscale1?url=${encodeURIComponent(link)}&resolusi=${scale >= 4 ? 4 : 2}`, {
    responseType: 'arraybuffer',
    timeout: 50000
  })
  return Buffer.from(r.data)
}

const REMINI_API = 'https://a.android.api.remini.ai/v1/mobile'
async function reminiApi(buffer) {
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16)
  const dev = {
    android_id: id,
    aaid: crypto.randomUUID(),
    backup: id + '_com.bigwinepot.nwdn.international',
    nonBackup: crypto.randomUUID()
  }
  const base = (extra) => ({
    'bsp-id': 'com.bigwinepot.nwdn.international.android',
    'build-number': '202514479',
    'build-version': '3.7.1020',
    country: 'US',
    'device-manufacturer': 'Samsung',
    'device-model': 'SM-G998B',
    'device-type': '6.8',
    language: 'en',
    locale: 'en_US',
    'os-version': '33',
    platform: 'Android',
    timezone: 'America/New_York',
    'android-id': dev.android_id,
    aaid: dev.aaid,
    'user-agent': 'okhttp/4.12.0',
    ...(extra || {})
  })

  const setup = (await axios.get('https://api.remini.ai/v1/mobile/oracle/setup', {
    timeout: 20000,
    headers: base({
      'first-install-timestamp': Math.floor(Date.now() / 1000) + 'E9',
      'backup-persistent-id': dev.backup,
      'non-backup-persistent-id': dev.nonBackup,
      environment: 'Production',
      'settings-response-version': 'v2',
      'is-app-running-in-background': 'false',
      'is-old-user': 'true',
      'app-set-id': 'd44bd45a-a45d-4470-9674-7348a8e3fb71'
    })
  })).data
  const token = setup?.settings?.__identity__?.token
  if (!token) throw new Error('Remini: token gagal')
  const auth = (extra) => ({ ...base(extra), 'identity-token': token })

  const md5 = crypto.createHash('md5').update(buffer).digest('base64')
  const info = await imageInfo(buffer).catch(() => ({}))
  const task = (await axios.post(REMINI_API + '/tasks', {
    image_content_type: 'image/jpeg',
    image_md5: md5,
    feature: { type: 'enhance', models: [] },
    metadata: { size: buffer.length, width: info.w, height: info.h },
    options: { high_quality_output: false, save_input: true }
  }, { headers: auth({ 'content-type': 'application/json; charset=UTF-8' }), timeout: 25000 })).data
  if (!task?.task_id || !task.upload_url || !task.upload_headers) throw new Error('Remini: task gagal')

  await axios.put(task.upload_url, buffer, {
    headers: { ...task.upload_headers, 'Content-Length': String(buffer.length), 'User-Agent': 'okhttp/4.12.0' },
    timeout: 45000,
    maxBodyLength: Infinity
  })
  await axios.post(REMINI_API + '/tasks/' + task.task_id + '/process', null, {
    headers: auth({ 'content-length': '0' }),
    timeout: 25000
  })

  for (let i = 0; i < 15; i++) {
    await sleep(3500)
    const st = (await axios.get(REMINI_API + '/tasks/' + task.task_id, { headers: auth(), timeout: 20000 })).data
    if (st?.status === 'completed') {
      const url = st.result?.outputs?.[0]?.url
      if (!url) break
      return Buffer.from((await axios.get(url, { responseType: 'arraybuffer', timeout: 45000 })).data)
    }
    if (st?.status === 'failed' || st?.status === 'error') throw new Error('Remini: task gagal')
  }
  throw new Error('Remini: timeout')
}

async function izukaUnblur(buffer) {
  const form = new FormData()
  form.append('image', buffer, { filename: 'image.jpg', contentType: 'image/jpeg' })
  const d = (await axios.post('https://my.izuka-api.xyz/api/tools/unblur', form, {
    headers: form.getHeaders(),
    timeout: 45000,
    maxBodyLength: Infinity
  })).data
  const url = d?.status && d?.result?.output_url?.[0]
  if (!url) throw new Error('Izuka-Unblur: respons kosong')
  return Buffer.from((await axios.get(String(url), { responseType: 'arraybuffer', timeout: 45000 })).data)
}

const IMAGE_PROVIDERS = [
  ['ImgLarger', (b, s) => withTimeout(imglarger(b, s), 60000, 'ImgLarger')],
  ['iLoveIMG', (b, s) => withTimeout(iloveimg(b, s), 55000, 'iLoveIMG')],
  ['Izuka', (b, s) => withTimeout(izukaImglarger(b, s), 45000, 'Izuka')],
  ['Nexadev', (b, s) => withTimeout(nexadev(b, s), 45000, 'Nexadev')],
  ['Remini', (b) => withTimeout(reminiApi(b), 65000, 'Remini')],
  ['Izuka-Unblur', (b) => withTimeout(izukaUnblur(b), 45000, 'Izuka-Unblur')]
]

async function validUpscale(out, srcInfo) {
  if (!Buffer.isBuffer(out) || out.length < 2000) return null
  if (!detectImageMagic(out)) return null
  try {
    const i = await imageInfo(out)
    // Must genuinely increase pixel count (not fake metadata or unchanged image)
    if (i.w * i.h < srcInfo.w * srcInfo.h * 1.3) return null
    return i
  } catch {
    return null
  }
}

async function enhanceImage(input, { scale = 2, online = true, budgetMs = 150000, allowLocalFallback = true, log = () => {} } = {}) {
  const src = await prepareImage(input)
  const srcInfo = await imageInfo(src)

  if (online) {
    const deadline = Date.now() + budgetMs
    for (const [name, fn] of IMAGE_PROVIDERS) {
      if (Date.now() > deadline) break
      try {
        const out = await fn(src, scale)
        const info = await validUpscale(out, srcInfo)
        if (!info) throw new Error('hasil tidak valid / resolusi tidak meningkat')
        const sharp = getSharp()
        let buf = out
        if (Math.max(info.w, info.h) > MAX_SIDE && sharp) {
          buf = await finalizeJpeg(await sharp(out).resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', kernel: 'lanczos3' }).toBuffer())
        } else if (info.format !== 'jpeg') {
          buf = await finalizeJpeg(out)
        }
        const meta = await imageInfo(buf)
        return {
          buffer: buf,
          mime: 'image/jpeg',
          engine: `AI ${name}`,
          isAI: true,
          from: { w: srcInfo.w, h: srcInfo.h },
          to: { w: meta.w, h: meta.h }
        }
      } catch (e) {
        log(`[HD] ${name} gagal: ${e.message}`)
      }
    }
  }

  if (!allowLocalFallback) {
    throw new Error('Semua server AI Upscaler online sedang sibuk/tidak tersedia.')
  }

  const buf = await localEnhance(src, scale)
  const meta = await imageInfo(buf)
  return {
    buffer: buf,
    mime: 'image/jpeg',
    engine: 'Lokal (Denoise + Lanczos + Sharpen)',
    isAI: false,
    from: { w: srcInfo.w, h: srcInfo.h },
    to: { w: meta.w, h: meta.h }
  }
}

// ========================================================================= HD VIDEO
const TARGET_SHORT = { '720p': 720, hd: 720, '1080p': 1080, '1080': 1080, fullhd: 1080, '2k': 1440, '4k': 2160 }

function normalizeVideoRes(res) {
  const r = String(res || '1080p').toLowerCase().trim()
  if (r === '4k' || r === '2160' || r === '2160p') return '4k'
  if (r === '2k' || r === '1440' || r === '1440p') return '2k'
  if (r === '720' || r === '720p' || r === 'hd') return '720p'
  return '1080p'
}

async function probeVideo(file) {
  const raw = await runCmd('ffprobe', [
    '-v', 'error',
    '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height,sample_aspect_ratio,duration:stream_side_data=rotation:stream_tags=rotate:format=duration',
    '-of', 'json',
    file
  ], { timeout: 30000 })
  const j = JSON.parse(raw || '{}')
  const s = (j.streams || [])[0]
  if (!s || !s.width || !s.height) throw new Error('tidak ada stream video valid')
  let rot = 0
  const sd = (s.side_data_list || []).find((x) => x.rotation !== undefined)
  if (sd) rot = Math.abs(Number(sd.rotation)) % 180
  else if (s.tags && s.tags.rotate) rot = Math.abs(Number(s.tags.rotate)) % 180
  let w = s.width
  let h = s.height
  const sar = /^(\d+):(\d+)$/.exec(s.sample_aspect_ratio || '')
  if (sar && Number(sar[2]) > 0 && Number(sar[1]) > 0) w = Math.round((w * Number(sar[1])) / Number(sar[2]))
  if (rot === 90) [w, h] = [h, w]
  return { w, h, duration: Number(s.duration || (j.format && j.format.duration)) || 0, ar: w / h }
}

async function localEnhanceVideo(inFile, res = '1080p', info = null) {
  const normRes = normalizeVideoRes(res)
  const target = TARGET_SHORT[normRes] || 1080
  const iv = info || (await probeVideo(inFile))
  const outW = iv.w <= iv.h ? Math.max(iv.w, target) : null
  const outH = iv.w <= iv.h ? null : Math.max(iv.h, target)
  const W = outW ? Math.round(outW / 2) * 2 : Math.round((outH * iv.ar) / 2) * 2
  const H = outH ? Math.round(outH / 2) * 2 : Math.round((outW / iv.ar) / 2) * 2
  const out = tmpFile('mp4')
  const vf = [
    'scale=iw*sar:ih:flags=lanczos',
    `scale=${W}:${H}:flags=lanczos`,
    'setsar=1',
    'hqdn3d=1.5:1.2:5:5',
    'unsharp=5:5:0.9:5:5:0.0',
    'eq=contrast=1.04:saturation=1.08'
  ].join(',')
  const args = [
    '-y', '-i', inFile,
    '-map', '0:v:0', '-map', '0:a?',
    '-vf', vf,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k',
    '-movflags', '+faststart',
    out
  ]
  try {
    await runCmd(ffmpegBin, args, { timeout: 300000 })
    return { file: out, w: W, h: H }
  } catch (e) {
    try { fs.unlinkSync(out) } catch {}
    throw e
  }
}

async function fixVideoAspect(file, srcInfo) {
  const cur = await probeVideo(file)
  const diff = Math.abs(cur.ar - srcInfo.ar) / srcInfo.ar
  if (diff < 0.03 && cur.w >= srcInfo.w * 0.95) return { file, fixed: false, w: cur.w, h: cur.h }
  if (cur.h < srcInfo.h * 0.95 && cur.w < srcInfo.w * 0.95) throw new Error('resolusi hasil lebih kecil dari asli')
  const H = Math.round(Math.max(cur.h, srcInfo.h) / 2) * 2
  const W = Math.round((H * srcInfo.ar) / 2) * 2
  const out = tmpFile('mp4')
  await runCmd(ffmpegBin, [
    '-y', '-i', file,
    '-map', '0:v:0', '-map', '0:a?',
    '-vf', `scale=iw*sar:ih,scale=${W}:${H}:flags=lanczos,setsar=1`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
    out
  ], { timeout: 240000 })
  return { file: out, fixed: true, w: W, h: H }
}

async function fetchRemoteHDVideo(videoBuffer, res = '1080p', directUrl = '') {
  const normRes = normalizeVideoRes(res)
  const link = directUrl || (await uploadBuffer(videoBuffer, `furina-vid-${Date.now()}.mp4`))
  if (!link) throw new Error('upload video sementara gagal')

  // Provider 1: Nexray HD Video
  try {
    const api = `https://api.nexray.eu.cc/tools/v1/hdvideo?url=${encodeURIComponent(link)}&resolusi=${encodeURIComponent(normRes)}`
    const { data } = await axios.get(api, { timeout: 120000, headers: { 'User-Agent': UA } })
    const resultUrl = data?.status && (typeof data.result === 'string' ? data.result : data.result?.url)
    if (resultUrl && /^https?:\/\//.test(resultUrl)) {
      const dl = await axios.get(resultUrl, { responseType: 'arraybuffer', timeout: 120000, maxContentLength: 100 * 1024 * 1024 })
      const buf = Buffer.from(dl.data)
      if (buf.length > 20 * 1024) return { buffer: buf, provider: 'AI Nexray' }
    }
  } catch {}

  // Provider 2: Faa HD Video
  try {
    const api = `https://api-faa.my.id/faa/hdvid?url=${encodeURIComponent(link)}`
    const { data } = await axios.get(api, { timeout: 120000, headers: { 'User-Agent': UA } })
    const resultUrl = data?.result?.download_url || data?.result?.url || (typeof data?.result === 'string' ? data.result : null)
    if (resultUrl && /^https?:\/\//.test(resultUrl)) {
      const dl = await axios.get(resultUrl, { responseType: 'arraybuffer', timeout: 120000, maxContentLength: 100 * 1024 * 1024 })
      const buf = Buffer.from(dl.data)
      if (buf.length > 20 * 1024) return { buffer: buf, provider: 'AI Faa' }
    }
  } catch {}

  throw new Error('Server AI HD Video online tidak merespons')
}

async function enhanceVideo(inputBuffer, { res = '1080p', directUrl = '', online = true, maxLocalSeconds = 90, log = () => {} } = {}) {
  if (!Buffer.isBuffer(inputBuffer) || inputBuffer.length < 1024) {
    throw new Error('File video kosong atau tidak valid')
  }
  const normRes = normalizeVideoRes(res)
  const src = tmpFile('mp4')
  const tmps = [src]

  try {
    fs.writeFileSync(src, inputBuffer)
    const info = await probeVideo(src)

    if (online) {
      try {
        const remote = await fetchRemoteHDVideo(inputBuffer, normRes, directUrl)
        const rf = tmpFile('mp4')
        tmps.push(rf)
        fs.writeFileSync(rf, remote.buffer)
        const fx = await fixVideoAspect(rf, info)
        if (fx.file !== rf) tmps.push(fx.file)
        const finalBuf = fs.readFileSync(fx.file)
        return {
          buffer: finalBuf,
          mimetype: 'video/mp4',
          engine: fx.fixed ? `${remote.provider} + Koreksi Rasio` : remote.provider,
          resolution: normRes,
          from: { w: info.w, h: info.h },
          to: { w: fx.w, h: fx.h }
        }
      } catch (e) {
        log(`[HDVID] Online gagal: ${e.message}`)
      }
    }

    if (info.duration && info.duration > maxLocalSeconds) {
      throw new Error(`Video terlalu panjang (${Math.round(info.duration)}s) untuk proses lokal (maks ${maxLocalSeconds}s).`)
    }
    const r = await localEnhanceVideo(src, normRes, info)
    tmps.push(r.file)
    const finalBuf = fs.readFileSync(r.file)
    return {
      buffer: finalBuf,
      mimetype: 'video/mp4',
      engine: 'Lokal FFmpeg (Lanczos + Denoise + Unsharp)',
      resolution: normRes,
      from: { w: info.w, h: info.h },
      to: { w: r.w, h: r.h }
    }
  } finally {
    for (const f of tmps) {
      try { fs.unlinkSync(f) } catch {}
    }
  }
}

module.exports = {
  uploadBuffer,
  detectImageMagic,
  imageInfo,
  enhanceImage,
  localEnhance,
  enhanceVideo,
  localEnhanceVideo,
  probeVideo,
  normalizeVideoRes,
  TARGET_SHORT
}
