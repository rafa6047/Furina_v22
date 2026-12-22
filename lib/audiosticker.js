/**
 * lib/audiosticker.js — Audio Sticker (Static & Animated WebP + OGG/Opus Audio) for Furina MD
 * Migrated from SC Mornye (plugins/sticker/audiosticker.js + assets/lib/audiosticker2.js).
 * Uses cantarelllaa, @ffmpeg-installer/ffmpeg / ffmpeg-static, file-type, node-webpmux (+ RIFF fallback),
 * anchored temp directory inside Furina, strict cleanup in finally blocks, and bounded sessions (no memory leaks).
 */
'use strict'

const baileys = require('cantarelllaa')
const {
  prepareWAMessageMedia,
  proto,
  downloadMediaMessage,
  downloadContentFromMessage,
  generateMessageID
} = baileys
const { randomBytes } = require('crypto')
const { execFile } = require('child_process')
const { promisify } = require('util')
const fsSync = require('fs')
const fs = fsSync.promises
const path = require('path')

const execFileAsync = promisify(execFile)

let FileType = null
try { FileType = require('file-type') } catch {}

let ffmpegBin = 'ffmpeg'
try {
  const installer = require('@ffmpeg-installer/ffmpeg')
  if (installer && installer.path && fsSync.existsSync(installer.path)) ffmpegBin = installer.path
} catch {}
if (ffmpegBin === 'ffmpeg') {
  try {
    const fStatic = require('ffmpeg-static')
    if (fStatic && fsSync.existsSync(fStatic)) ffmpegBin = fStatic
  } catch {}
}

const TEMP_DIR = path.resolve(__dirname, '..', 'temp')
const MAX_DURATION = 25
const SESSION_SECONDS = 60
const MAX_SESSIONS = 150

if (!globalThis.__furinaAudioStickerSessions) {
  globalThis.__furinaAudioStickerSessions = new Map()
}
const sessions = globalThis.__furinaAudioStickerSessions

async function ensureTempDir() {
  await fs.mkdir(TEMP_DIR, { recursive: true })
}

function patchProtoInstance(p) {
  const M = p?.Message
  if (!M || M.__audioStickerPatchedV3) return

  if (M.StickerMessage) {
    const prevStickerEncode = M.StickerMessage.encode
    M.StickerMessage.encode = function (message, writer) {
      const audio = message?.audioMessage
      if (audio && Object.prototype.hasOwnProperty.call(message, 'audioMessage')) {
        delete message.audioMessage
      }
      const w = prevStickerEncode.call(this, message, writer)
      if (audio && M.AudioMessage) {
        message.audioMessage = audio
        M.AudioMessage.encode(audio, w.uint32(210).fork()).ldelim()
      }
      return w
    }

    if (typeof M.StickerMessage.fromObject === 'function') {
      const prevStickerFromObj = M.StickerMessage.fromObject
      M.StickerMessage.fromObject = function (object) {
        const msg = prevStickerFromObj.call(this, object)
        if (object?.audioMessage) {
          msg.audioMessage = M.AudioMessage?.fromObject
            ? M.AudioMessage.fromObject(object.audioMessage)
            : object.audioMessage
        }
        return msg
      }
    }
  }

  const prevMsgEncode = M.encode
  M.encode = function (message, writer) {
    const asm = message?.audioStickerMessage
    if (asm) {
      if (Object.prototype.hasOwnProperty.call(message, 'stickerMessage')) {
        delete message.stickerMessage
      }
      if (Object.prototype.hasOwnProperty.call(message, 'audioStickerMessage')) {
        delete message.audioStickerMessage
      }
    }
    const w = prevMsgEncode.call(this, message, writer)
    if (asm && M.FutureProofMessage) {
      message.audioStickerMessage = asm
      M.FutureProofMessage.encode(asm, w.uint32(1074).fork()).ldelim()
    }
    return w
  }

  if (typeof M.fromObject === 'function') {
    const prevMsgFromObj = M.fromObject
    M.fromObject = function (object) {
      const msg = prevMsgFromObj.call(this, object)
      if (object?.audioStickerMessage) {
        const inner = object.audioStickerMessage.message || object.audioStickerMessage
        if (inner?.stickerMessage && object.audioStickerMessage.message?.stickerMessage?.audioMessage) {
          inner.stickerMessage.audioMessage = object.audioStickerMessage.message.stickerMessage.audioMessage
        }
        msg.audioStickerMessage = { message: inner }
        delete msg.stickerMessage
        if (inner) {
          Object.setPrototypeOf(msg, inner)
        }
      }
      return msg
    }
  }

  M.__audioStickerPatchedV3 = true
}

function ensurePatched() {
  patchProtoInstance(proto)
  for (const pkg of ['cantarelllaa', '@whiskeysockets/baileys', 'baileys']) {
    try {
      const mod = require(pkg)
      if (mod?.proto) patchProtoInstance(mod.proto)
      if (mod?.default?.proto) patchProtoInstance(mod.default.proto)
    } catch {}
  }
}

function getSessionKey(m) {
  return `${m.chat}:${m.sender}`
}

function clearUserSession(key) {
  const existing = sessions.get(key)
  if (existing?.timer) clearTimeout(existing.timer)
  sessions.delete(key)
}

function pruneExpiredSessions() {
  const now = Date.now()
  for (const [k, v] of sessions.entries()) {
    if (!v || now > v.expiresAt) clearUserSession(k)
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value
    if (!oldestKey) break
    clearUserSession(oldestKey)
  }
}

function unwrapMessageContainer(raw) {
  let cur = raw
  for (let i = 0; i < 6 && cur; i++) {
    const next =
      cur.ephemeralMessage?.message ||
      cur.viewOnceMessageV2?.message ||
      cur.viewOnceMessageV2Extension?.message ||
      cur.viewOnceMessage?.message ||
      cur.documentWithCaptionMessage?.message ||
      cur.editedMessage?.message
    if (!next) break
    cur = next
  }
  return cur || {}
}

function detectMediaInfo(node) {
  if (!node) return { kind: null, mime: '', seconds: 0, mediaObj: null, dlType: null }

  const container = unwrapMessageContainer(node.message || node.fakeObj?.message || {})
  const mtype =
    node.mtype ||
    node.type ||
    Object.keys(container).find(k =>
      /imageMessage|videoMessage|stickerMessage|audioMessage|documentMessage/i.test(k)
    ) ||
    ''

  const directMsg =
    node.msg && typeof node.msg === 'object' && (node.msg.mediaKey || node.msg.url || node.msg.directPath || node.msg.mimetype)
      ? node.msg
      : null

  const mediaObj =
    directMsg ||
    container[mtype] ||
    container.videoMessage ||
    container.imageMessage ||
    container.stickerMessage ||
    container.audioMessage ||
    container.documentMessage ||
    (node.mediaKey || node.url || node.directPath ? node : null)

  const mime = String(node.mimetype || mediaObj?.mimetype || '').toLowerCase()
  const seconds = Number(mediaObj?.seconds || node.seconds || node.msg?.seconds || 0)

  if (/video/i.test(mime) || /videoMessage/i.test(mtype)) {
    const dlType = /documentMessage/i.test(mtype) ? 'document' : 'video'
    return { kind: 'video', mime: mime || 'video/mp4', seconds, mediaObj, dlType }
  }
  if (/webp/i.test(mime) || /stickerMessage/i.test(mtype)) {
    const isAnim = Boolean(mediaObj?.isAnimated)
    return { kind: 'webp', mime: 'image/webp', seconds, isAnimated: isAnim, mediaObj, dlType: 'sticker' }
  }
  if (/image/i.test(mime) || /imageMessage/i.test(mtype)) {
    const dlType = /documentMessage/i.test(mtype) ? 'document' : 'image'
    return { kind: 'image', mime: mime || 'image/jpeg', seconds: 0, mediaObj, dlType }
  }
  if (/audio|ogg|opus|mpeg|mp3|wav|m4a|aac/i.test(mime) || /audioMessage/i.test(mtype)) {
    const dlType = /documentMessage/i.test(mtype) ? 'document' : 'audio'
    return { kind: 'audio', mime: mime || 'audio/mpeg', seconds, mediaObj, dlType }
  }
  return { kind: null, mime: '', seconds: 0, mediaObj: null, dlType: null }
}

async function downloadBuffer(node, info, client) {
  if (!node) return null

  if (info?.mediaObj && info?.dlType && (info.mediaObj.mediaKey || info.mediaObj.directPath || info.mediaObj.url)) {
    try {
      const stream = await downloadContentFromMessage(info.mediaObj, info.dlType)
      const chunks = []
      for await (const chunk of stream) chunks.push(chunk)
      const buf = Buffer.concat(chunks)
      if (buf.length) return buf
    } catch {}
  }

  if (node.fakeObj?.message || node.message) {
    try {
      const msgObj = node.fakeObj?.message ? node.fakeObj : node
      const buf = await downloadMediaMessage(
        msgObj,
        'buffer',
        {},
        {
          logger: { info: () => {}, error: () => {}, warn: () => {} },
          reuploadRequest: client?.updateMediaMessage
        }
      )
      if (buf?.length) return buf
    } catch {}
  }

  if (typeof node.download === 'function') {
    try {
      const buf = await node.download()
      if (buf?.length) return buf
    } catch {}
  }

  return null
}

function buildExifPayload(packname, author) {
  const json = {
    'sticker-pack-id': 'com.furinamd.audiosticker',
    'sticker-pack-name': String(packname ?? ''),
    'sticker-pack-publisher': String(author ?? ''),
    emojis: ['🔊']
  }
  const exifAttr = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00
  ])
  const jsonBuff = Buffer.from(JSON.stringify(json), 'utf-8')
  const exif = Buffer.concat([exifAttr, jsonBuff])
  exif.writeUIntLE(jsonBuff.length, 14, 4)
  return exif
}

function injectExifRiffFallback(webpBuffer, exifData) {
  if (
    !Buffer.isBuffer(webpBuffer) ||
    webpBuffer.length < 16 ||
    webpBuffer.toString('ascii', 0, 4) !== 'RIFF' ||
    webpBuffer.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    return webpBuffer
  }

  const chunks = []
  let offset = 12
  let hasVp8x = false
  let isAnim = false

  while (offset + 8 <= webpBuffer.length) {
    const id = webpBuffer.toString('ascii', offset, offset + 4)
    const size = webpBuffer.readUInt32LE(offset + 4)
    const padded = size + (size % 2)
    const end = Math.min(webpBuffer.length, offset + 8 + padded)
    const rawChunk = Buffer.from(webpBuffer.subarray(offset, end))

    if (id === 'VP8X') hasVp8x = true
    if (id === 'ANIM' || id === 'ANMF') isAnim = true
    if (id !== 'EXIF') chunks.push({ id, rawChunk })

    offset = end
  }

  if (!hasVp8x) {
    const vp8x = Buffer.alloc(18)
    vp8x.write('VP8X', 0, 4, 'ascii')
    vp8x.writeUInt32LE(10, 4)
    vp8x[8] = 0x18
    vp8x.writeUIntLE(511, 12, 3)
    vp8x.writeUIntLE(511, 15, 3)
    chunks.unshift({ id: 'VP8X', rawChunk: vp8x })
  } else {
    const vp8xEntry = chunks.find(c => c.id === 'VP8X')
    if (vp8xEntry && vp8xEntry.rawChunk.length >= 18) {
      vp8xEntry.rawChunk[8] |= 0x08
      if (isAnim) vp8xEntry.rawChunk[8] |= 0x02
    }
  }

  const padByte = exifData.length % 2 === 1 ? Buffer.from([0x00]) : Buffer.alloc(0)
  const exifHeader = Buffer.alloc(8)
  exifHeader.write('EXIF', 0, 4, 'ascii')
  exifHeader.writeUInt32LE(exifData.length, 4)
  chunks.push({ id: 'EXIF', rawChunk: Buffer.concat([exifHeader, exifData, padByte]) })

  const body = Buffer.concat(chunks.map(c => c.rawChunk))
  const header = Buffer.alloc(12)
  header.write('RIFF', 0, 4, 'ascii')
  header.writeUInt32LE(body.length + 4, 4)
  header.write('WEBP', 8, 4, 'ascii')

  return Buffer.concat([header, body])
}

async function addStickerExif(webpBuffer, packname, author) {
  const exifData = buildExifPayload(packname, author)
  try {
    const webpMod = require('node-webpmux')
    const WebpImage = webpMod.default?.Image || webpMod.Image || webpMod.default
    if (WebpImage) {
      const img = new WebpImage()
      await img.load(webpBuffer)
      img.exif = exifData
      return await img.save(null)
    }
  } catch {}
  return injectExifRiffFallback(webpBuffer, exifData)
}

function isWebpAnimated(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) return false
  if (buf.toString('ascii', 12, 16) === 'VP8X' && (buf[20] & 0x02) !== 0) return true
  return buf.includes(Buffer.from('ANIM'))
}

async function videoBufferToAnimatedWebp(buffer, maxBytes = 880 * 1024) {
  await ensureTempDir()
  const tmpId = randomBytes(6).toString('hex')
  const inPath = path.join(TEMP_DIR, `as_vid_${tmpId}.mp4`)
  const outPath = path.join(TEMP_DIR, `as_out_${tmpId}.webp`)

  const encodeAttempt = async (fps, qv) => {
    await execFileAsync(ffmpegBin, [
      '-y',
      '-i', inPath,
      '-t', String(MAX_DURATION),
      '-vf', `fps=${fps},scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,setsar=1`,
      '-c:v', 'libwebp',
      '-lossless', '0',
      '-compression_level', '6',
      '-q:v', String(qv),
      '-loop', '0',
      '-preset', 'picture',
      '-an',
      '-vsync', '0',
      outPath
    ], { timeout: 120000 })
    return await fs.readFile(outPath)
  }

  try {
    await fs.writeFile(inPath, buffer)
    const profiles = [
      [10, 50],
      [8, 36],
      [6, 24],
      [5, 16]
    ]
    let webp = null
    for (const [fps, qv] of profiles) {
      webp = await encodeAttempt(fps, qv)
      if (webp.length <= maxBytes) break
    }
    return webp
  } finally {
    await fs.unlink(inPath).catch(() => {})
    await fs.unlink(outPath).catch(() => {})
  }
}

async function imageBufferToWebp(buffer) {
  try {
    const sharp = require('sharp')
    return await sharp(buffer, { animated: true })
      .rotate()
      .resize(512, 512, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 }
      })
      .webp({ quality: 82 })
      .toBuffer()
  } catch {
    await ensureTempDir()
    const tmpId = randomBytes(6).toString('hex')
    let ext = 'jpg'
    if (FileType) {
      try {
        const ft = await FileType.fromBuffer(buffer)
        if (ft && ft.ext) ext = ft.ext
      } catch {}
    }
    const inPath = path.join(TEMP_DIR, `as_img_${tmpId}.${ext}`)
    const outPath = path.join(TEMP_DIR, `as_img_out_${tmpId}.webp`)
    try {
      await fs.writeFile(inPath, buffer)
      await execFileAsync(ffmpegBin, [
        '-y',
        '-i', inPath,
        '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,setsar=1',
        '-c:v', 'libwebp',
        '-lossless', '0',
        '-q:v', '80',
        '-an',
        outPath
      ], { timeout: 60000 })
      return await fs.readFile(outPath)
    } finally {
      await fs.unlink(inPath).catch(() => {})
      await fs.unlink(outPath).catch(() => {})
    }
  }
}

async function buildStickerWithExif(buffer, kind, packname, author) {
  let rawWebp = buffer
  if (kind === 'video') rawWebp = await videoBufferToAnimatedWebp(buffer)
  else if (kind === 'image') rawWebp = await imageBufferToWebp(buffer)
  return await addStickerExif(rawWebp, packname, author)
}

function parseFfmpegDuration(stderrText) {
  const matches = [...String(stderrText || '').matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)]
  if (!matches.length) return 0
  const last = matches[matches.length - 1]
  const sec = Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3])
  return Number.isFinite(sec) ? sec : 0
}

function generateWaveform(seedBuf, length = 64) {
  const wf = Buffer.alloc(length)
  for (let i = 0; i < length; i++) {
    const b = seedBuf && seedBuf.length ? seedBuf[(i * 19 + 7) % seedBuf.length] : i * 11
    wf[i] = 18 + (b % 76)
  }
  return wf
}

async function convertToOggOpus(buffer, ext = 'mp3') {
  await ensureTempDir()
  const tmpId = randomBytes(6).toString('hex')
  let safeExt = String(ext || 'mp3').replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'mp3'
  if (FileType) {
    try {
      const ft = await FileType.fromBuffer(buffer)
      if (ft && ft.ext) safeExt = ft.ext
    } catch {}
  }
  const inPath = path.join(TEMP_DIR, `ptt_in_${tmpId}.${safeExt}`)
  const outPath = path.join(TEMP_DIR, `ptt_out_${tmpId}.ogg`)
  try {
    await fs.writeFile(inPath, buffer)
    const { stderr } = await execFileAsync(ffmpegBin, [
      '-y',
      '-i', inPath,
      '-vn',
      '-map', '0:a:0',
      '-t', String(MAX_DURATION),
      '-af', 'aresample=48000:async=1:first_pts=0',
      '-c:a', 'libopus',
      '-b:a', '48k',
      '-vbr', 'on',
      '-compression_level', '10',
      '-ac', '1',
      '-ar', '48000',
      '-application', 'audio',
      '-avoid_negative_ts', 'make_zero',
      '-f', 'ogg',
      outPath
    ], { timeout: 90000 })
    const oggBuffer = await fs.readFile(outPath)
    if (!oggBuffer || oggBuffer.length < 200) {
      throw new Error('Jalur audio kosong atau terlalu pendek.')
    }
    const realSeconds = parseFfmpegDuration(stderr)
    return { oggBuffer, realSeconds }
  } finally {
    await fs.unlink(inPath).catch(() => {})
    await fs.unlink(outPath).catch(() => {})
  }
}

async function buildAudioMessageFromBuffer(client, buffer, ext, fallbackSeconds = 0, uploadOpts = {}) {
  const { oggBuffer, realSeconds } = await convertToOggOpus(buffer, ext)

  const { audioMessage } = await prepareWAMessageMedia(
    { audio: oggBuffer, mimetype: 'audio/ogg; codecs=opus', ptt: true },
    { upload: client.waUploadToServer, ...uploadOpts }
  )

  const chosenSec = realSeconds > 0 ? realSeconds : fallbackSeconds > 0 ? fallbackSeconds : 5
  const finalSeconds = Math.max(1, Math.min(MAX_DURATION, Math.round(chosenSec)))

  audioMessage.seconds = finalSeconds
  audioMessage.ptt = true
  audioMessage.mimetype = 'audio/ogg; codecs=opus'
  if (!audioMessage.waveform || !audioMessage.waveform.length) {
    audioMessage.waveform = generateWaveform(oggBuffer)
  }

  return audioMessage
}

async function sendCombinedAudioSticker(client, chat, stickerBuffer, isAnimated, audioMsg) {
  ensurePatched()

  const isNewsletter = String(chat || '').endsWith('@newsletter')
  const prepared = await prepareWAMessageMedia(
    { sticker: stickerBuffer, isAnimated },
    isNewsletter
      ? { upload: client.waUploadToServer, jid: chat, isNewsletter: true }
      : { upload: client.waUploadToServer }
  )

  prepared.stickerMessage.isAnimated = Boolean(isAnimated)
  prepared.stickerMessage.audioMessage = audioMsg

  if (isNewsletter && typeof client.query === 'function') {
    const bytes = proto.Message.encode({
      audioStickerMessage: { message: prepared },
      messageContextInfo: { messageSecret: randomBytes(32) }
    }).finish()
    const id = typeof generateMessageID === 'function'
      ? generateMessageID()
      : '3EB0' + randomBytes(12).toString('hex').toUpperCase()
    await client.query({
      tag: 'message',
      attrs: { to: chat, id, type: 'media' },
      content: [
        { tag: 'meta', attrs: { contenttype: 'sticker' } },
        { tag: 'plaintext', attrs: { mediatype: 'sticker' }, content: bytes }
      ]
    })
    return
  }

  const payload = {
    __proto__: prepared,
    audioStickerMessage: { message: prepared },
    messageContextInfo: { messageSecret: randomBytes(32) }
  }

  await client.relayMessage(chat, payload, {})
}

function startStickerSession({ m, client, send, stickerBuffer, isAnimated, packname, author, usedPrefix, command, targetChat }) {
  pruneExpiredSessions()
  const key = getSessionKey(m)
  clearUserSession(key)

  const timer = setTimeout(() => {
    if (sessions.has(key)) {
      sessions.delete(key)
      if (client?.sendMessage) {
        client.sendMessage(m.chat, {
          text: `⏰ *SESI AUDIO STICKER BERAKHIR*\n> _Waktu tunggu ${SESSION_SECONDS} detik telah habis. Silakan kirim ulang foto jika ingin membuat Audio Sticker._`
        }, { quoted: m }).catch(() => {})
      }
    }
  }, SESSION_SECONDS * 1000)
  if (timer.unref) timer.unref()

  sessions.set(key, {
    stickerBuffer,
    isAnimated,
    packname,
    author,
    targetChat: targetChat || m.chat,
    expiresAt: Date.now() + SESSION_SECONDS * 1000,
    processing: false,
    timer
  })

  return send(
    `✦ *SESI AUDIO STICKER AKTIF* ✦\n` +
    `> _Media stiker berhasil disimpan ke dalam sesi sementara._\n\n` +
    `╭─「 *DETAIL SESI* 」\n` +
    `│ ◦ *Pack* : *${packname}*\n` +
    `│ ◦ *Author* : *${author}*\n` +
    `│ ◦ *Tipe* : \`${isAnimated ? 'Animated GIF' : 'Static Image'}\`\n` +
    `│ ◦ *Durasi Audio Maks* : \`${MAX_DURATION} Detik\`\n` +
    `│ ◦ *Batas Waktu* : \`${SESSION_SECONDS} Detik\`\n` +
    `╰───────────────\n\n` +
    `╭─「 *LANGKAH SELANJUTNYA* 」\n` +
    `│ 1. Kirim *Audio MP3 / Voice Note / Video* langsung ke chat ini\n` +
    `│ 2. Atau *Reply Audio / Voice Note / Video* dengan \`${usedPrefix}${command}\`\n` +
    `│ 3. Ketik \`${usedPrefix}${command} batal\` untuk membatalkan\n` +
    `╰───────────────`
  )
}

async function consumeSessionWithAudio(m, client, send, react, session, audioNode, audioInfo) {
  const key = getSessionKey(m)
  session.processing = true
  await react('⏳')

  try {
    const audioBuf = await downloadBuffer(audioNode, audioInfo, client)
    if (!audioBuf || !audioBuf.length) throw new Error('Gagal mengunduh file audio/video.')

    const ext =
      audioInfo.kind === 'video'
        ? 'mp4'
        : /ogg|opus/i.test(audioInfo.mime)
        ? 'ogg'
        : /mp4|m4a|aac/i.test(audioInfo.mime)
        ? 'm4a'
        : 'mp3'

    const dest = session.targetChat || m.chat
    const uploadOpts = String(dest).endsWith('@newsletter') ? { jid: dest, isNewsletter: true } : {}
    const audioMsg = await buildAudioMessageFromBuffer(client, audioBuf, ext, audioInfo.seconds, uploadOpts)

    await sendCombinedAudioSticker(
      client,
      dest,
      session.stickerBuffer,
      session.isAnimated,
      audioMsg
    )

    clearUserSession(key)
    await react('✅')
    if (dest !== m.chat) {
      await send(`✅ Audio Sticker berhasil dikirim ke channel \`${dest}\`.`)
    }
  } catch (err) {
    session.processing = false
    console.error('[AUDIOSTICKER SESSION ERROR]', err)
    await react('❌')
    await send(`❌ Gagal menggabungkan suara ke stiker: ${err?.message || String(err)}`)
  }
}

async function handleAudioStickerCommand(m, extra = {}) {
  const { sock, conn, text = '', reply, usedPrefix = '.', command = 'audiosticker', targetChat = null } = extra
  const client = sock || conn || global.Furina
  const send = reply || (t => client.sendMessage(m.chat, { text: t }, { quoted: m }))
  const react = async (emoji) => {
    if (client?.sendMessage && m?.key) {
      await client.sendMessage(m.chat, { react: { text: emoji, key: m.key } }).catch(() => {})
    }
  }

  const key = getSessionKey(m)
  const activeSession = sessions.get(key)
  const rawText = String(text || '').trim()

  if (/^(batal|cancel|stop)$/i.test(rawText)) {
    if (!activeSession) return send('⚠️ Tidak ada sesi Audio Sticker yang sedang aktif.')
    clearUserSession(key)
    await react('✅')
    return send('✅ Sesi Audio Sticker berhasil dibatalkan.')
  }

  const ownInfo = detectMediaInfo(m)
  const quoted = m.quoted
  const quotedInfo = detectMediaInfo(quoted)

  const hasOwnVisual = ownInfo.kind === 'video' || ownInfo.kind === 'image' || ownInfo.kind === 'webp'
  const hasQuotedVisual = quotedInfo.kind === 'video' || quotedInfo.kind === 'image' || quotedInfo.kind === 'webp'
  const hasOwnAudio = ownInfo.kind === 'audio'
  const hasQuotedAudio = quotedInfo.kind === 'audio'

  if (activeSession && !activeSession.processing && (hasOwnAudio || hasQuotedAudio) && !hasOwnVisual) {
    const targetAudioNode = hasOwnAudio ? m : quoted
    const targetAudioInfo = hasOwnAudio ? ownInfo : quotedInfo
    return await consumeSessionWithAudio(m, client, send, react, activeSession, targetAudioNode, targetAudioInfo)
  }

  if (!hasOwnVisual && !hasQuotedVisual && !hasOwnAudio && !hasQuotedAudio) {
    if (activeSession) {
      const remSec = Math.max(1, Math.ceil((activeSession.expiresAt - Date.now()) / 1000))
      return send(
        `⏳ *SESI MASIH AKTIF (${remSec} DETIK)*\n\n` +
        `Silakan kirim *Audio MP3 / Voice Note* atau reply sebuah audio dengan \`${usedPrefix}${command}\`.\n` +
        `Ketik \`${usedPrefix}${command} batal\` untuk membatalkan sesi.`
      )
    }

    return send(
      `✦ *AUDIO STICKER GENERATOR* ✦\n` +
      `> _Buat stiker gambar atau GIF bergerak yang mengeluarkan suara saat diketuk._\n\n` +
      `╭─「 *CARA PAKAI (VERSI FOTO)* 」\n` +
      `│ 1. Kirim/Reply *Foto/Stiker* dengan \`${usedPrefix}${command}\`\n` +
      `│ 2. Bot membuka sesi selama *${SESSION_SECONDS} detik*\n` +
      `│ 3. Kirim/Reply *Audio MP3 / Voice Note* (maks ${MAX_DURATION}d)!\n` +
      `╰───────────────\n\n` +
      `╭─「 *CARA PAKAI (VERSI VIDEO)* 」\n` +
      `│ ◦ Kirim/Reply *Video (maks ${MAX_DURATION} detik)* dengan \`${usedPrefix}${command}\`\n` +
      `│   _(Otomatis jadi stiker GIF bergerak + suara video)_\n` +
      `│ ◦ Custom Pack: \`${usedPrefix}${command} PackName|Author\`\n` +
      `╰───────────────`
    )
  }

  if (!hasOwnVisual && !hasQuotedVisual && (hasOwnAudio || hasQuotedAudio)) {
    return send(
      `⚠️ *FOTO / STIKER BELUM DIPILIH*\n\n` +
      `Silakan kirim atau reply *Foto / Stiker* terlebih dahulu dengan perintah \`${usedPrefix}${command}\`, lalu kirim audionya dalam *${SESSION_SECONDS} detik*.`
    )
  }

  await react('⏳')

  try {
    ensurePatched()

    const [customPack, customAuth] = rawText.includes('|')
      ? rawText.split('|').map(s => s.trim())
      : [rawText, '']

    const packname = customPack || global.packname || global.botname || 'Furina MD'
    const author = customAuth || global.author || global.ownername || m.pushName || 'FallZx Infinity'

    const visualNode = hasOwnVisual ? m : quoted
    const visualInfo = hasOwnVisual ? ownInfo : quotedInfo
    const isVideo = visualInfo.kind === 'video'
    const videoSeconds = visualInfo.seconds || 0

    if (isVideo && videoSeconds > MAX_DURATION) {
      await react('❌')
      return send(`⚠️ Durasi video maksimal *${MAX_DURATION} detik* untuk dijadikan Audio Sticker.`)
    }

    const visualData = await downloadBuffer(visualNode, visualInfo, client)
    if (!visualData || !visualData.length) throw new Error('Gagal mengunduh media foto/video.')

    const stickerBuffer = await buildStickerWithExif(visualData, visualInfo.kind, packname, author)
    const isAnimated = isVideo || isWebpAnimated(stickerBuffer)
    const dest = targetChat || m.chat
    const uploadOpts = String(dest).endsWith('@newsletter') ? { jid: dest, isNewsletter: true } : {}

    if (hasOwnVisual && hasQuotedAudio) {
      const audioBuf = await downloadBuffer(quoted, quotedInfo, client)
      if (!audioBuf || !audioBuf.length) throw new Error('Gagal mengunduh audio yang di-reply.')
      const ext = /ogg|opus/i.test(quotedInfo.mime) ? 'ogg' : /mp4|m4a|aac/i.test(quotedInfo.mime) ? 'm4a' : 'mp3'
      const audioMsg = await buildAudioMessageFromBuffer(client, audioBuf, ext, quotedInfo.seconds, uploadOpts)
      await sendCombinedAudioSticker(client, dest, stickerBuffer, isAnimated, audioMsg)
      clearUserSession(key)
      await react('✅')
      if (dest !== m.chat) await send(`✅ Audio Sticker berhasil dikirim ke channel \`${dest}\`.`)
      return
    }

    if (isVideo) {
      try {
        const audioMsg = await buildAudioMessageFromBuffer(client, visualData, 'mp4', videoSeconds, uploadOpts)
        await sendCombinedAudioSticker(client, dest, stickerBuffer, true, audioMsg)
        clearUserSession(key)
        await react('✅')
        if (dest !== m.chat) await send(`✅ Audio Sticker berhasil dikirim ke channel \`${dest}\`.`)
        return
      } catch {
        await react('⏳')
        return await startStickerSession({
          m, client, send, stickerBuffer, isAnimated: true, packname, author, usedPrefix, command, targetChat: dest
        })
      }
    }

    return await startStickerSession({
      m, client, send, stickerBuffer, isAnimated, packname, author, usedPrefix, command, targetChat: dest
    })
  } catch (e) {
    console.error('[AUDIOSTICKER ERROR]', e)
    await react('❌')
    await send(`❌ Gagal memproses media: ${e?.message || String(e)}`)
  }
}

async function handleAudioStickerSession(client, m, reply) {
  if (!m || m.fromMe) return false
  const key = getSessionKey(m)
  const session = sessions.get(key)
  if (!session || session.processing) return false

  if (Date.now() > session.expiresAt) {
    clearUserSession(key)
    return false
  }

  const bodyText = String(m.text || m.body || '').trim()
  if (/^[./!#]?(audiosticker|stikeraudio|stickeraudio|figurinhasom|saudio|audiostickerch|as2ch)\b/i.test(bodyText)) {
    return false
  }

  const ownInfo = detectMediaInfo(m)
  const quoted = m.quoted
  const quotedInfo = detectMediaInfo(quoted)

  const isDirectAudio = ownInfo.kind === 'audio' || ownInfo.kind === 'video'
  const isReplyToAudio = !bodyText && (quotedInfo.kind === 'audio' || quotedInfo.kind === 'video')
  if (!isDirectAudio && !isReplyToAudio) return false

  const send = reply || (t => client.sendMessage(m.chat, { text: t }, { quoted: m }))
  const react = async (emoji) => {
    if (client?.sendMessage && m?.key) {
      await client.sendMessage(m.chat, { react: { text: emoji, key: m.key } }).catch(() => {})
    }
  }

  const targetNode = isDirectAudio ? m : quoted
  const targetInfo = isDirectAudio ? ownInfo : quotedInfo
  await consumeSessionWithAudio(m, client, send, react, session, targetNode, targetInfo)
  return true
}

module.exports = {
  ensurePatched,
  imageBufferToWebp,
  videoBufferToAnimatedWebp,
  addStickerExif,
  convertToOggOpus,
  buildStickerWithExif,
  buildAudioMessageFromBuffer,
  sendCombinedAudioSticker,
  handleAudioStickerCommand,
  handleAudioStickerSession,
  sessions
}
