/**
 * lib/ai_service.js — Verified Multi-Provider AI Chat / Assistant / Vision Service for Furina MD
 * Providers (all verified from Furina's installed SDKs & SC Mornye):
 * 1. Official Google Gemini SDK (@google/generative-ai) with global.aiso key rotation + Vision support
 * 2. Official OpenAI Chat Completions (when global.keyopenai is configured)
 * 3. Verified ChatGPT backend-anon PoW (ported from SC Mornye chatgpt.e5.js)
 * 4. Verified VanxOne scrapers (DeepSeek NoteGPT, Claude Haiku, Qwen3, UnlimitedAI)
 * 5. Verified Pollinations Text endpoint (https://text.pollinations.ai/) as final fallback
 */
'use strict'

const axios = require('axios')
const crypto = require('crypto')

let GoogleGenerativeAI = null
try {
  GoogleGenerativeAI = require('@google/generative-ai').GoogleGenerativeAI
} catch {}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
let _geminiKeyIdx = 0

function getGeminiKeys() {
  const keys = []
  if (Array.isArray(global.aiso)) {
    for (const k of global.aiso) {
      if (typeof k === 'string' && k.trim().length > 10) keys.push(k.trim())
    }
  }
  if (process.env.GEMINI_API_KEY) keys.unshift(process.env.GEMINI_API_KEY.trim())
  return [...new Set(keys)]
}

async function askGemini(prompt, options = {}) {
  if (!GoogleGenerativeAI) throw new Error('@google/generative-ai tidak tersedia')
  const keys = getGeminiKeys()
  if (!keys.length) throw new Error('API key Gemini (global.aiso) belum dikonfigurasi')

  const systemPrompt = options.systemPrompt || ''
  const models = options.models || ['gemini-2.0-flash', 'gemini-1.5-flash']
  const imageBuffer = options.imageBuffer || null
  const imageMime = options.imageMime || 'image/jpeg'

  let lastErr = null
  const maxTries = Math.min(keys.length, 4)
  for (let i = 0; i < maxTries; i++) {
    const key = keys[(_geminiKeyIdx + i) % keys.length]
    const genAI = new GoogleGenerativeAI(key)
    for (const modelName of models) {
      try {
        const model = genAI.getGenerativeModel({
          model: modelName,
          ...(systemPrompt ? { systemInstruction: systemPrompt } : {})
        })
        const parts = [{ text: String(prompt) }]
        if (Buffer.isBuffer(imageBuffer) && imageBuffer.length > 0) {
          parts.push({
            inlineData: {
              data: imageBuffer.toString('base64'),
              mimeType: imageMime
            }
          })
        }
        const res = await Promise.race([
          model.generateContent(parts),
          new Promise((_, rej) => setTimeout(() => rej(new Error('Gemini timeout')), 30000))
        ])
        const text = res?.response?.text?.()?.trim()
        if (text) {
          _geminiKeyIdx = (_geminiKeyIdx + i + 1) % keys.length
          return { ok: true, text, provider: `Gemini (${modelName})` }
        }
      } catch (e) {
        lastErr = e
      }
    }
  }
  throw lastErr || new Error('Gemini gagal menghasilkan respons')
}

async function askOpenAI(prompt, options = {}) {
  const key = process.env.OPENAI_API_KEY || (typeof global.keyopenai === 'string' ? global.keyopenai.trim() : '')
  if (!key || key === '-' || key.length < 15) throw new Error('OpenAI API key tidak dikonfigurasi')

  const messages = []
  if (options.systemPrompt) messages.push({ role: 'system', content: options.systemPrompt })
  messages.push({ role: 'user', content: String(prompt) })

  const { data } = await axios.post('https://api.openai.com/v1/chat/completions', {
    model: options.model || 'gpt-4o-mini',
    messages,
    temperature: 0.7
  }, {
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json'
    },
    timeout: 30000
  })

  const text = data?.choices?.[0]?.message?.content?.trim()
  if (!text) throw new Error('OpenAI respons kosong')
  return { ok: true, text, provider: 'OpenAI' }
}

// Verified ChatGPT backend-anon PoW (adapted from SC Mornye chatgpt.e5.js)
function _oaiBaseCfg() {
  const cores = [8, 12, 16, 24]
  const screens = [3000, 4000, 6000]
  const core = cores[Math.floor(Math.random() * cores.length)]
  const screen = screens[Math.floor(Math.random() * screens.length)]
  return [
    core + screen, new Date().toString(), 4294705152, 0, UA,
    'https://cdn.oaistatic.com/assets/main.js', 'dpl=abc',
    'en-US', 'en-US,en', 0, 'webdriver-false', 'location', crypto.randomUUID()
  ]
}

function _solvePow(seed, diff) {
  const cfg = _oaiBaseCfg()
  for (let i = 0; i < 300000; i++) {
    cfg[3] = i
    const b64 = Buffer.from(JSON.stringify(cfg)).toString('base64')
    const hash = crypto.createHash('sha3-512').update(seed + b64).digest('hex')
    if (hash.slice(0, diff.length) <= diff) return 'gAAAAAB' + b64
  }
  return 'wQ8jGT' + Buffer.from(seed).toString('base64')
}

async function askChatGPTAnon(prompt) {
  const base = 'https://chatgpt.com/backend-anon'
  const deviceId = crypto.randomUUID()
  const initP = 'gAAAAAC' + Buffer.from(JSON.stringify(_oaiBaseCfg())).toString('base64')

  const reqRes = await fetch(base + '/sentinel/chat-requirements', {
    method: 'POST',
    signal: AbortSignal.timeout(20000),
    headers: {
      'user-agent': UA,
      'content-type': 'application/json',
      accept: '*/*',
      'oai-device-id': deviceId,
      'oai-language': 'en-US',
      origin: 'https://chatgpt.com',
      referer: 'https://chatgpt.com/'
    },
    body: JSON.stringify({ p: initP })
  })
  if (!reqRes.ok) throw new Error(`ChatGPT anon HTTP ${reqRes.status}`)
  const req = await reqRes.json()
  const powToken = req.proofofwork ? _solvePow(req.proofofwork.seed, req.proofofwork.difficulty) : null

  const res = await fetch(base + '/conversation', {
    method: 'POST',
    signal: AbortSignal.timeout(35000),
    headers: {
      'user-agent': UA,
      'content-type': 'application/json',
      accept: 'text/event-stream',
      'oai-device-id': deviceId,
      'oai-language': 'en-US',
      'openai-sentinel-chat-requirements-token': req.token,
      ...(powToken ? { 'openai-sentinel-proof-token': powToken } : {}),
      origin: 'https://chatgpt.com',
      referer: 'https://chatgpt.com/'
    },
    body: JSON.stringify({
      action: 'next',
      messages: [{
        id: crypto.randomUUID(),
        author: { role: 'user' },
        content: { content_type: 'text', parts: [String(prompt)] },
        metadata: {}
      }],
      parent_message_id: crypto.randomUUID(),
      model: 'auto',
      timezone_offset_min: -420,
      history_and_training_disabled: true,
      conversation_mode: { kind: 'primary_assistant' },
      websocket_request_id: crypto.randomUUID()
    })
  })
  if (!res.ok) throw new Error(`ChatGPT conv HTTP ${res.status}`)
  const raw = await res.text()
  let answer = ''
  for (const line of raw.split('\n')) {
    if (!line.startsWith('data: ')) continue
    const payload = line.slice(6).trim()
    if (payload === '[DONE]') break
    try {
      const j = JSON.parse(payload)
      const parts = j?.message?.author?.role === 'assistant' ? j.message.content?.parts : null
      if (parts && typeof parts[0] === 'string') answer = parts[0]
    } catch {}
  }
  if (!answer.trim()) throw new Error('ChatGPT anon respons kosong')
  return { ok: true, text: answer.trim(), provider: 'ChatGPT' }
}

async function askPollinationsText(prompt, options = {}) {
  const messages = []
  if (options.systemPrompt) messages.push({ role: 'system', content: options.systemPrompt })
  messages.push({ role: 'user', content: String(prompt) })

  const { data } = await axios.post('https://text.pollinations.ai/', {
    messages,
    model: options.model || 'openai',
    private: true
  }, {
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
    timeout: 30000,
    responseType: 'text'
  })

  const text = typeof data === 'string' ? data.trim() : (data?.choices?.[0]?.message?.content || '').trim()
  if (!text || text.startsWith('<!DOCTYPE') || text.startsWith('<html')) {
    throw new Error('Pollinations text respons tidak valid')
  }
  return { ok: true, text, provider: 'Pollinations AI' }
}

async function askVanxoneFallback(prompt, preferred = 'claude') {
  const vx = require('./vanxone_scrapers')
  const order = preferred === 'deepseek'
    ? [vx.chatDeepSeek, vx.chatClaude, vx.chatQwen]
    : preferred === 'qwen'
    ? [vx.chatQwen, vx.chatClaude, vx.chatDeepSeek]
    : [vx.chatClaude, vx.chatQwen, vx.chatDeepSeek]

  for (const fn of order) {
    try {
      const r = await fn(prompt)
      if (r && r.status && r.reply && !String(r.reply).trim().startsWith('{')) {
        return { ok: true, text: String(r.reply).trim(), provider: 'VanxOne AI' }
      }
    } catch {}
  }
  throw new Error('VanxOne AI scrapers tidak tersedia')
}

async function chat(prompt, options = {}) {
  const cleanPrompt = String(prompt || '').trim()
  if (!cleanPrompt) throw new Error('Pertanyaan atau prompt tidak boleh kosong.')

  const preferred = String(options.preferred || 'auto').toLowerCase()
  const fullPrompt = options.systemPrompt && preferred === 'chatgpt'
    ? `${options.systemPrompt}\n\nUser: ${cleanPrompt}`
    : cleanPrompt

  // Image multimodal always prefers Gemini first
  if (options.imageBuffer) {
    try {
      return await askGemini(cleanPrompt, options)
    } catch (e) {
      throw new Error(`AI Vision gagal: ${e.message}`)
    }
  }

  const chain = []
  if (preferred === 'gemini') {
    chain.push(() => askGemini(cleanPrompt, options))
    chain.push(() => askPollinationsText(cleanPrompt, options))
    chain.push(() => askChatGPTAnon(fullPrompt))
    chain.push(() => askVanxoneFallback(fullPrompt, 'claude'))
  } else if (preferred === 'chatgpt' || preferred === 'openai') {
    chain.push(() => askOpenAI(cleanPrompt, options))
    chain.push(() => askChatGPTAnon(fullPrompt))
    chain.push(() => askGemini(cleanPrompt, options))
    chain.push(() => askPollinationsText(cleanPrompt, options))
  } else if (preferred === 'deepseek') {
    chain.push(() => askVanxoneFallback(fullPrompt, 'deepseek'))
    chain.push(() => askGemini(cleanPrompt, options))
    chain.push(() => askPollinationsText(cleanPrompt, options))
  } else {
    chain.push(() => askGemini(cleanPrompt, options))
    chain.push(() => askPollinationsText(cleanPrompt, options))
    chain.push(() => askChatGPTAnon(fullPrompt))
    chain.push(() => askOpenAI(cleanPrompt, options))
    chain.push(() => askVanxoneFallback(fullPrompt, 'claude'))
  }

  const errors = []
  for (const step of chain) {
    try {
      const res = await step()
      if (res && res.ok && res.text) return res
    } catch (e) {
      errors.push(e.message)
    }
  }

  throw new Error(`Semua layanan AI sedang tidak dapat dijangkau (${errors.slice(0, 3).join(' | ')})`)
}

module.exports = {
  askGemini,
  askOpenAI,
  askChatGPTAnon,
  askPollinationsText,
  chat
}
