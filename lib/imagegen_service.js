/**
 * lib/imagegen_service.js — Verified Create Image Prompt & AI Video Service for Furina MD
 * - Validates non-empty prompt & encodes cleanly
 * - Provider 1: Verified AIArtClient (lib/aiart.js from SC Mornye — Flux2, Realistic, Anime, ZImage, Wan2.2 Video)
 * - Provider 2: Verified Pollinations Image (https://image.pollinations.ai/prompt/...) with redirect following & timeout
 * - Strict image magic-byte validation (PNG / JPEG / WebP, >= 2KB) — NEVER sends HTML error pages or empty buffers!
 */
'use strict'

const axios = require('axios')
const { AIArtClient, getModel } = require('./aiart')

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const aiArtClient = new AIArtClient()

function isValidImageBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 2048) return false
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true // PNG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true // JPEG
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return true // WEBP
  return false
}

function mapStyleToModel(style = '') {
  const s = String(style || '').toLowerCase()
  if (/anime|waifu|manga/.test(s)) return 'raemu_lighting'
  if (/cartoon|disney|3d/.test(s)) return 'disney_cartoon_sdxl'
  if (/real|photo|realistic/.test(s)) return 'juggernaut_lighting'
  if (/flux/.test(s)) return 'flux2_klein_fast'
  return 'dream_shape_lighting'
}

async function generateWithAIArt(prompt, options = {}) {
  const modelId = options.model || mapStyleToModel(options.style)
  const model = getModel(modelId)
  const ratio = options.ratio || '1:1'

  const res = await Promise.race([
    aiArtClient.generateImage(prompt, {
      model: model.id,
      ratio,
      negativePrompt: options.negativePrompt || 'lowres, blurry, bad anatomy, watermark, text'
    }),
    new Promise((_, rej) => setTimeout(() => rej(new Error('AIArtGen timeout')), 90000))
  ])

  const images = res?.images || res?.data || res?.result || []
  const first = Array.isArray(images) ? images[0] : images
  const imgUrl = typeof first === 'string' ? first : (first?.url || first?.image_url || first?.src)
  if (!imgUrl || !/^https?:\/\//.test(imgUrl)) {
    throw new Error('AIArtGen tidak mengembalikan URL gambar')
  }

  const dl = await axios.get(imgUrl, {
    responseType: 'arraybuffer',
    timeout: 45000,
    maxRedirects: 5,
    headers: { 'User-Agent': UA }
  })
  const buf = Buffer.from(dl.data)
  if (!isValidImageBuffer(buf)) throw new Error('Buffer dari AIArtGen bukan gambar valid')

  return {
    buffer: buf,
    url: imgUrl,
    provider: `AIArtGen (${model.name})`,
    mimetype: buf[0] === 0x89 ? 'image/png' : 'image/jpeg'
  }
}

async function generateWithPollinations(prompt, options = {}) {
  const width = Number(options.width) || 1024
  const height = Number(options.height) || 1024
  const seed = Math.floor(Math.random() * 1000000)
  const model = options.pollinationsModel || 'flux'
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${width}&height=${height}&nologo=true&enhance=true&model=${encodeURIComponent(model)}&seed=${seed}`

  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 60000,
    maxRedirects: 5,
    headers: { 'User-Agent': UA, Accept: 'image/*,*/*;q=0.8' },
    validateStatus: (s) => s >= 200 && s < 300
  })

  const ct = String(res.headers['content-type'] || '').toLowerCase()
  const buf = Buffer.from(res.data)
  if (ct.includes('text/html') || !isValidImageBuffer(buf)) {
    throw new Error('Pollinations tidak mengembalikan file gambar valid')
  }

  return {
    buffer: buf,
    url,
    provider: `Pollinations (${model})`,
    mimetype: buf[0] === 0x89 ? 'image/png' : 'image/jpeg'
  }
}

async function generateImage(prompt, options = {}) {
  const cleanPrompt = String(prompt || '').trim()
  if (!cleanPrompt) throw new Error('Prompt gambar tidak boleh kosong.')

  const styledPrompt = options.stylePrompt ? `${cleanPrompt}, ${options.stylePrompt}` : cleanPrompt
  const errors = []

  // Try AIArtGen first, then Pollinations (Flux -> Turbo)
  const providers = [
    () => generateWithAIArt(styledPrompt, options),
    () => generateWithPollinations(styledPrompt, { ...options, pollinationsModel: 'flux' }),
    () => generateWithPollinations(styledPrompt, { ...options, pollinationsModel: 'turbo' })
  ]

  for (const run of providers) {
    try {
      const result = await run()
      if (result && isValidImageBuffer(result.buffer)) return result
    } catch (e) {
      errors.push(e.message)
    }
  }

  throw new Error(`Gagal membuat gambar dari prompt (${errors.join(' | ')})`)
}

async function generateVideoFromTextOrImage(prompt, options = {}) {
  const cleanPrompt = String(prompt || '').trim()
  if (!cleanPrompt) throw new Error('Prompt video tidak boleh kosong.')

  const fn = options.imageBuffer && typeof aiArtClient.imageToVideo === 'function'
    ? () => aiArtClient.imageToVideo(options.imageBuffer, cleanPrompt, { engine: options.engine || 'wan', ratio: options.ratio || '16:9' })
    : () => aiArtClient.generateVideo(cleanPrompt, { engine: options.engine || 'wan', ratio: options.ratio || '16:9' })

  const res = await Promise.race([
    fn(),
    new Promise((_, rej) => setTimeout(() => rej(new Error('AI Video timeout (180s)')), 180000))
  ])

  const videos = res?.videos || res?.data || res?.result || []
  const first = Array.isArray(videos) ? videos[0] : videos
  const vidUrl = typeof first === 'string' ? first : (first?.url || first?.video_url || first?.src)
  if (!vidUrl || !/^https?:\/\//.test(vidUrl)) throw new Error('AI Video tidak mengembalikan URL video')

  const dl = await axios.get(vidUrl, {
    responseType: 'arraybuffer',
    timeout: 90000,
    maxRedirects: 5,
    maxContentLength: 60 * 1024 * 1024,
    headers: { 'User-Agent': UA }
  })
  const buf = Buffer.from(dl.data)
  if (buf.length < 16 * 1024) throw new Error('File video hasil AI kosong')
  return { buffer: buf, url: vidUrl, mimetype: 'video/mp4', provider: 'AIArtGen Video' }
}

module.exports = {
  isValidImageBuffer,
  generateImage,
  generateVideoFromTextOrImage,
  aiArtClient
}
