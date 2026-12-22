/**
 * lib/channel_security.js — Permanent Auto-Active Anti-Unfollow Channel Security Middleware for Furina MD
 * Migrated from SC Mornye / Ourin standard mechanism.
 *
 * PERMANENT MODE:
 * - Always active automatically on startup, restart, and reconnect.
 * - No manual ON/OFF toggle command or config disable switch.
 * - Strictly enforces follow verification on BOTH official WhatsApp Channels:
 *   1. https://whatsapp.com/channel/0029VaBOlsv002TEjlntTE2D (120363186130999681@newsletter)
 *   2. https://whatsapp.com/channel/0029Vb8xSqi0AgWJaiZ9Qm16 (120363294025983803@newsletter)
 */
'use strict'

const fs = require('fs')
const path = require('path')
const {
  normalizeNumber,
  getConfiguredOwners,
  isCreator,
  isOwner
} = require('./identity_guard')

const DB_DIR = path.resolve(__dirname, '..', 'database')
const DB_PATH = path.join(DB_DIR, 'channel_security.json')

const CACHE_TTL_DAYS = 7
const ALLOW_GROUP_ADMINS = true

const STATUS = Object.freeze({
  FOLLOWED: 'FOLLOWED',
  PARTIALLY_FOLLOWED: 'PARTIALLY_FOLLOWED',
  NOT_FOLLOWED: 'NOT_FOLLOWED',
  CHECK_FAILED: 'CHECK_FAILED'
})

// Immutable official channels — exact URLs, invite codes, and JIDs preserved verbatim
const OFFICIAL_CHANNELS = Object.freeze([
  Object.freeze({
    id: 'channel_1',
    name: 'FallZx Infinity',
    code: '0029VaBOlsv002TEjlntTE2D',
    jid: '120363186130999681@newsletter',
    url: 'https://whatsapp.com/channel/0029VaBOlsv002TEjlntTE2D'
  }),
  Object.freeze({
    id: 'channel_2',
    name: 'Channel Resmi 2',
    code: '0029Vb8xSqi0AgWJaiZ9Qm16',
    jid: '120363294025983803@newsletter',
    url: 'https://whatsapp.com/channel/0029Vb8xSqi0AgWJaiZ9Qm16'
  })
])

function logChannelDiagnostic(level, message, details = {}) {
  try {
    const prefix = '[CHANNEL_SECURITY][DIAGNOSTIC]'
    const payload = details && Object.keys(details).length > 0 ? ` ${JSON.stringify(details)}` : ''
    if (level === 'error') console.error(`${prefix} ${message}${payload}`)
    else if (level === 'warn') console.warn(`${prefix} ${message}${payload}`)
    else console.log(`${prefix} ${message}${payload}`)
  } catch {}
}

function extractChannelCode(urlOrCode) {
  if (!urlOrCode) return ''
  const raw = String(urlOrCode).trim()
  if (!raw) return ''
  const match = raw.match(/https?:\/\/(?:www\.)?whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i)
  if (match && match[1]) return match[1]
  return raw.replace(/^\/+|\/+$/g, '')
}

function getMandatoryChannels() {
  return OFFICIAL_CHANNELS
}

function buildBlockedMessage() {
  const [ch1, ch2] = OFFICIAL_CHANNELS
  return `🔒 *ᴀᴋsᴇs ғᴜʀɪɴᴀ ᴍᴅ ᴅɪʙᴀᴛᴀsɪ*

ʜᴀʟᴏ! ᴋᴀᴍᴜ ʜᴀʀᴜs ᴍᴇɴɢɪᴋᴜᴛɪ ᴋᴇᴅᴜᴀ ᴡʜᴀᴛsᴀᴘᴘ ᴄʜᴀɴɴᴇʟ ʀᴇsᴍɪ ᴋᴀᴍɪ sᴇʙᴇʟᴜᴍ ᴍᴇɴɢɢᴜɴᴀᴋᴀɴ ғɪᴛᴜʀ ʙᴏᴛ.

╭─「 *ᴡᴀᴊɪʙ ғᴏʟʟᴏᴡ* 」
│
│ ① *${ch1.name}*
│ ${ch1.url}
│
│ ② *${ch2.name}*
│ ${ch2.url}
│
╰────────────────

✨ sɪʟᴀᴋᴀɴ ғᴏʟʟᴏᴡ ᴋᴇᴅᴜᴀ ᴄʜᴀɴɴᴇʟ ʟᴀʟᴜ ᴋᴇᴛɪᴋ: \`.verif\` ᴜɴᴛᴜᴋ ᴍᴇᴍʙᴜᴋᴀ ᴀᴋsᴇs.`
}

const CHECK_FAILED_MESSAGE = `⚠️ *ɢᴀɢᴀʟ ᴍᴇᴍᴇʀɪᴋsᴀ sᴛᴀᴛᴜs ᴄʜᴀɴɴᴇʟ*

sɪsᴛᴇᴍ ᴛɪᴅᴀᴋ ᴅᴀᴘᴀᴛ ᴍᴇᴍᴠᴇʀɪғɪᴋᴀsɪ sᴛᴀᴛᴜs ᴋᴇᴀɴɢɢᴏᴛᴀᴀɴ ᴋᴀʀᴇɴᴀ ᴋᴇɴᴅᴀʟᴀ ʀᴇsᴘᴏɴs ᴀᴘɪ / ᴋᴏɴᴇᴋsɪ ᴡʜᴀᴛsᴀᴘᴘ ɴᴇᴡsʟᴇᴛᴛᴇʀ.

ᴋᴀᴍᴜ ᴛɪᴅᴀᴋ ᴅɪᴀɴɢɢᴀᴘ ʙᴇʟᴜᴍ ғᴏʟʟᴏᴡ. sɪʟᴀᴋᴀɴ ᴄᴏʙᴀ ᴘᴇᴍᴇʀɪᴋsᴀᴀɴ ᴜʟᴀɴɢ ᴅᴇɴɢᴀɴ ᴍᴇɴɢᴇᴛɪᴋ:
📌 \`.verif retry\` ᴀᴛᴀᴜ \`.verif refresh\``

function buildPartialMessage(statusInfo = null) {
  const [ch1, ch2] = OFFICIAL_CHANNELS
  const hasFlags = statusInfo && (typeof statusInfo.channel1 === 'boolean' || typeof statusInfo.channel2 === 'boolean')
  const ch1Tag = hasFlags ? (statusInfo.channel1 ? ' (✔)' : ' (✖)') : ''
  const ch2Tag = hasFlags ? (statusInfo.channel2 ? ' (✔)' : ' (✖)') : ''

  return `⚠️ *ᴠᴇʀɪғɪᴋᴀsɪ ʙᴇʟᴜᴍ ʟᴇɴɢᴋᴀᴘ*

ᴋᴀᴍᴜ ʙᴀʀᴜ ᴍᴇɴɢɪᴋᴜᴛɪ sᴀʟᴀʜ sᴀᴛᴜ ᴄʜᴀɴɴᴇʟ. ᴡᴀᴊɪʙ ᴍᴇɴɢɪᴋᴜᴛɪ *ᴋᴇᴅᴜᴀ* ᴡʜᴀᴛsᴀᴘᴘ ᴄʜᴀɴɴᴇʟ ʀᴇsᴍɪ ᴜɴᴛᴜᴋ ᴍᴇɴɢᴀᴋsᴇs ғᴜʀɪɴᴀ ᴍᴅ:

╭─「 *ᴡᴀᴊɪʙ ғᴏʟʟᴏᴡ* 」
│
│ ① *${ch1.name}*${ch1Tag}
│ ${ch1.url}
│
│ ② *${ch2.name}*${ch2Tag}
│ ${ch2.url}
│
╰────────────────

✨ sᴇᴛᴇʟᴀʜ ғᴏʟʟᴏᴡ ᴋᴇᴅᴜᴀɴʏᴀ, ᴋᴇᴛɪᴋ: \`.verif\``
}

const BLOCKED_MESSAGE = buildBlockedMessage()
const PARTIAL_MESSAGE = buildPartialMessage()

// Whitelisted verification commands only (no manual ON/OFF toggle commands)
const WHITELIST_COMMANDS = new Set([
  'verif',
  'verify',
  'cekverif',
  'checkverif',
  'unverif',
  'unverify'
])

const memoryCache = new Map()

function ensureDbDir() {
  if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true })
}

function cleanSender(sender) {
  if (!sender) return ''
  const num = normalizeNumber(sender)
  if (num) return num
  return String(sender).split('@')[0].split(':')[0].replace(/[^0-9]/g, '')
}

function resolveSenderIds(sender, conn = null, m = null) {
  const ids = []
  const addId = (raw) => {
    if (!raw) return
    const str = String(raw).trim()
    if (!str || str.endsWith('@g.us') || str.endsWith('@newsletter') || str === 'status@broadcast') return
    const cleaned = cleanSender(str)
    if (cleaned && !ids.includes(cleaned)) ids.push(cleaned)
    if (str.endsWith('@lid') && conn?.store?.contacts?.[str]) {
      const contact = conn.store.contacts[str]
      const mapped = cleanSender(contact.id || contact.phoneNumber || contact.jid)
      if (mapped && !ids.includes(mapped)) ids.unshift(mapped)
    }
  }

  const rawCandidates = [
    m?.key?.participantAlt,
    m?.key?.remoteJidAlt,
    sender,
    m?.sender,
    m?.key?.participant,
    m?.participant,
    (!m?.isGroup && m?.key?.remoteJid) ? m.key.remoteJid : null
  ].filter(Boolean)

  const phoneFirst = rawCandidates.filter(c => !String(c).endsWith('@lid'))
  const lidCandidates = rawCandidates.filter(c => String(c).endsWith('@lid'))

  for (const c of [...phoneFirst, ...lidCandidates]) addId(c)
  return ids
}

function loadDatabase() {
  try {
    ensureDbDir()
    if (!fs.existsSync(DB_PATH)) {
      fs.writeFileSync(DB_PATH, JSON.stringify({}, null, 2), 'utf8')
      return
    }
    const data = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'))
    const owners = getConfiguredOwners()
    for (const [key, val] of Object.entries(data)) {
      if (owners.has(key) && val?.status === STATUS.NOT_FOLLOWED) continue
      memoryCache.set(key, val)
    }
  } catch (e) {
    console.error('[CHANNEL_SECURITY] Failed to load database:', e.message)
  }
}

function saveDatabase() {
  try {
    ensureDbDir()
    const owners = getConfiguredOwners()
    const obj = {}
    for (const [key, val] of memoryCache.entries()) {
      if (owners.has(key)) continue
      obj[key] = val
    }
    fs.writeFileSync(DB_PATH, JSON.stringify(obj, null, 2), 'utf8')
  } catch (e) {
    console.error('[CHANNEL_SECURITY] Failed to save database:', e.message)
  }
}

loadDatabase()

function evaluateRecord(record) {
  if (!record) {
    return { status: STATUS.NOT_FOLLOWED, expired: false, channel1: false, channel2: false, record: null }
  }

  const now = Date.now()
  if (record.expiresAt && now > record.expiresAt) {
    return {
      status: STATUS.NOT_FOLLOWED,
      expired: true,
      channel1: Boolean(record.channel1),
      channel2: Boolean(record.channel2),
      record
    }
  }

  if (record.status === STATUS.CHECK_FAILED) {
    return {
      status: STATUS.CHECK_FAILED,
      expired: false,
      channel1: Boolean(record.channel1),
      channel2: Boolean(record.channel2),
      record,
      error: record.error || 'Kendala koneksi API WhatsApp Newsletter'
    }
  }

  const ch1 = Boolean(record.channel1)
  const ch2 = Boolean(record.channel2)

  if (record.status === STATUS.PARTIALLY_FOLLOWED) {
    return { status: STATUS.PARTIALLY_FOLLOWED, expired: false, record, channel1: ch1, channel2: ch2 }
  }

  if (record.status === STATUS.FOLLOWED) {
    if (ch1 && ch2) {
      return { status: STATUS.FOLLOWED, expired: false, record, channel1: true, channel2: true }
    }
    if (ch1 || ch2) {
      return { status: STATUS.PARTIALLY_FOLLOWED, expired: false, record, channel1: ch1, channel2: ch2 }
    }
    return { status: STATUS.NOT_FOLLOWED, expired: false, channel1: false, channel2: false, record }
  }

  return { status: record.status || STATUS.NOT_FOLLOWED, expired: false, channel1: ch1, channel2: ch2, record }
}

function getUserStatus(sender, conn = null, m = null) {
  if (isCreator(sender, conn, m) || isOwner(sender, conn, m)) {
    return {
      status: STATUS.FOLLOWED,
      expired: false,
      channel1: true,
      channel2: true,
      isBypass: true,
      record: { sender: cleanSender(sender), status: STATUS.FOLLOWED, channel1: true, channel2: true }
    }
  }

  const candidateIds = resolveSenderIds(sender, conn, m)
  if (!candidateIds.length) {
    return { status: STATUS.NOT_FOLLOWED, expired: false, channel1: false, channel2: false, record: null }
  }

  let fallbackResult = null
  for (const id of candidateIds) {
    const record = memoryCache.get(id)
    if (!record) continue
    const evaluated = evaluateRecord(record)
    if (evaluated.status === STATUS.FOLLOWED && !evaluated.expired) {
      for (const aliasId of candidateIds) {
        if (!memoryCache.has(aliasId)) memoryCache.set(aliasId, record)
      }
      return evaluated
    }
    if (!fallbackResult) fallbackResult = evaluated
  }

  return fallbackResult || { status: STATUS.NOT_FOLLOWED, expired: false, channel1: false, channel2: false, record: null }
}

function verifyUser(sender, verifiedBy = 'user_claim', customTtlDays = null, channelsStatus = { channel1: true, channel2: true }, conn = null, m = null) {
  const candidateIds = resolveSenderIds(sender, conn, m)
  const primaryId = candidateIds[0] || cleanSender(sender)
  if (!primaryId) return null

  const days = customTtlDays || CACHE_TTL_DAYS
  const ttlMs = days * 24 * 60 * 60 * 1000
  const now = Date.now()

  const ch1 = Boolean(channelsStatus?.channel1)
  const ch2 = Boolean(channelsStatus?.channel2)
  const isBoth = ch1 && ch2
  const isPartial = !isBoth && (ch1 || ch2)

  const record = {
    sender: primaryId,
    status: isBoth ? STATUS.FOLLOWED : (isPartial ? STATUS.PARTIALLY_FOLLOWED : STATUS.NOT_FOLLOWED),
    verifiedAt: now,
    expiresAt: isBoth ? now + ttlMs : 0,
    ttlDays: days,
    channel1: ch1,
    channel2: ch2,
    verifiedBy
  }

  for (const id of (candidateIds.length ? candidateIds : [primaryId])) {
    memoryCache.set(id, { ...record, sender: id })
  }
  saveDatabase()
  return record
}

function recordCheckFailed(sender, errorMessage = 'API Error', conn = null, m = null) {
  const candidateIds = resolveSenderIds(sender, conn, m)
  const primaryId = candidateIds[0] || cleanSender(sender)
  if (!primaryId) return null

  const current = getUserStatus(sender, conn, m)
  if (current.status === STATUS.FOLLOWED && !current.expired) return current.record

  const record = {
    sender: primaryId,
    status: STATUS.CHECK_FAILED,
    checkedAt: Date.now(),
    error: errorMessage,
    channel1: Boolean(current.channel1),
    channel2: Boolean(current.channel2),
    expiresAt: 0
  }

  for (const id of (candidateIds.length ? candidateIds : [primaryId])) {
    memoryCache.set(id, { ...record, sender: id })
  }
  return record
}

function clearUserCache(sender, conn = null, m = null) {
  const candidateIds = resolveSenderIds(sender, conn, m)
  const ids = candidateIds.length ? candidateIds : [cleanSender(sender)].filter(Boolean)
  if (!ids.length) return
  for (const id of ids) memoryCache.delete(id)
  saveDatabase()
}

function revokeUser(sender, reason = 'unfollowed', conn = null, m = null) {
  const candidateIds = resolveSenderIds(sender, conn, m)
  const ids = candidateIds.length ? candidateIds : [cleanSender(sender)].filter(Boolean)
  if (!ids.length) return false

  const now = Date.now()
  for (const id of ids) {
    const record = memoryCache.get(id) || { sender: id }
    record.status = STATUS.NOT_FOLLOWED
    record.revokedAt = now
    record.revokeReason = reason
    record.expiresAt = 0
    record.channel1 = false
    record.channel2 = false
    memoryCache.set(id, record)
  }

  saveDatabase()
  return true
}

async function checkSingleChannelLive(sock, channel) {
  const inviteCode = channel.code

  if (!sock || typeof sock.newsletterMetadata !== 'function') {
    const errMsg = 'API Baileys sock.newsletterMetadata tidak tersedia pada socket aktif'
    logChannelDiagnostic('error', `Gagal mengambil metadata ${channel.id} (${channel.name}): ${errMsg}`)
    return {
      success: false,
      channelId: channel.id,
      channel: channel.name,
      url: channel.url,
      code: inviteCode,
      id: channel.jid,
      source: 'unavailable',
      error: errMsg
    }
  }

  let inviteError = null
  let jidError = null

  if (inviteCode) {
    try {
      const meta = await sock.newsletterMetadata('invite', inviteCode)
      if (meta && (meta.id || meta.name)) {
        const state = meta.state ? String(meta.state).toUpperCase() : 'ACTIVE'
        if (state && state !== 'ACTIVE') {
          return {
            success: false,
            channelId: channel.id,
            channel: channel.name,
            url: channel.url,
            code: inviteCode,
            id: meta.id || channel.jid,
            name: meta.name || channel.name,
            state,
            source: 'invite',
            error: `Status channel tidak aktif (${state})`
          }
        }
        return {
          success: true,
          channelId: channel.id,
          channel: channel.name,
          url: channel.url,
          code: inviteCode,
          id: meta.id || channel.jid,
          name: meta.name || channel.name,
          invite: meta.invite || inviteCode,
          state,
          subscribers: meta.subscribers,
          viewerRole: meta.viewer_metadata?.role || null,
          source: 'invite',
          verified: true
        }
      }
      inviteError = new Error('Respons newsletterMetadata("invite") kosong')
    } catch (err) {
      inviteError = err
    }
  }

  if (channel.jid) {
    try {
      const meta = await sock.newsletterMetadata('jid', channel.jid)
      if (meta && (meta.id || meta.name)) {
        const state = meta.state ? String(meta.state).toUpperCase() : 'ACTIVE'
        if (state && state !== 'ACTIVE') {
          return {
            success: false,
            channelId: channel.id,
            channel: channel.name,
            url: channel.url,
            code: inviteCode,
            id: meta.id || channel.jid,
            name: meta.name || channel.name,
            state,
            source: 'jid',
            error: `Status channel tidak aktif (${state})`
          }
        }
        return {
          success: true,
          channelId: channel.id,
          channel: channel.name,
          url: channel.url,
          code: inviteCode,
          id: meta.id || channel.jid,
          name: meta.name || channel.name,
          invite: meta.invite || inviteCode,
          state,
          subscribers: meta.subscribers,
          viewerRole: meta.viewer_metadata?.role || null,
          source: 'jid',
          verified: true
        }
      }
      jidError = new Error('Respons newsletterMetadata("jid") kosong')
    } catch (err) {
      jidError = err
    }
  }

  const finalError = jidError || inviteError
  return {
    success: false,
    channelId: channel.id,
    channel: channel.name,
    url: channel.url,
    code: inviteCode,
    id: channel.jid,
    source: 'error',
    error: finalError ? (finalError.message || String(finalError)) : 'Respons API tidak valid / timeout'
  }
}

async function validateChannelsLive(sock) {
  const [ch1Def, ch2Def] = OFFICIAL_CHANNELS
  const [res1, res2] = await Promise.all([
    checkSingleChannelLive(sock, ch1Def),
    checkSingleChannelLive(sock, ch2Def)
  ])

  const allOk = Boolean(res1.success && res2.success)
  let errorMessage = null
  if (!allOk) {
    const errs = []
    if (!res1.success) errs.push(`Channel 1 (${res1.channel}): ${res1.error || 'Gagal mengambil metadata'}`)
    if (!res2.success) errs.push(`Channel 2 (${res2.channel}): ${res2.error || 'Gagal mengambil metadata'}`)
    errorMessage = errs.join('; ')
  }

  return {
    success: allOk,
    status: allOk ? STATUS.FOLLOWED : STATUS.CHECK_FAILED,
    channel1: res1,
    channel2: res2,
    channels: [res1, res2],
    error: errorMessage
  }
}

/**
 * Permanent Always-On Security Gatekeeper (cannot be disabled).
 * Checks access on incoming commands before dispatch. Never throws.
 */
async function checkChannelSecurity(m, conn, command, options = {}) {
  try {
    const cmd = String(command || '').toLowerCase().trim()
    if (!cmd || WHITELIST_COMMANDS.has(cmd)) return true

    if (options.isOwner || m?.isCreator || m?.isOwner || isCreator(m?.sender, conn, m) || isOwner(m?.sender, conn, m)) {
      return true
    }

    if (m?.isGroup && (options.isAdmin || m?.isAdmin) && ALLOW_GROUP_ADMINS) {
      return true
    }

    const userStatus = getUserStatus(m?.sender, conn, m)
    if (userStatus.status === STATUS.FOLLOWED && !userStatus.expired) return true

    if (userStatus.status === STATUS.CHECK_FAILED) {
      await conn.sendMessage(m.chat, {
        text: `${CHECK_FAILED_MESSAGE}\n\n_Detail: ${userStatus.error || 'Respons API tidak valid'}_`
      }, { quoted: m }).catch(() => {})
      return false
    }

    if (userStatus.status === STATUS.PARTIALLY_FOLLOWED) {
      await conn.sendMessage(m.chat, {
        text: buildPartialMessage(userStatus)
      }, { quoted: m }).catch(() => {})
      return false
    }

    await conn.sendMessage(m.chat, {
      text: buildBlockedMessage()
    }, { quoted: m }).catch(() => {})
    return false
  } catch (err) {
    logChannelDiagnostic('error', 'Exception inside checkChannelSecurity', { error: err?.message })
    return false
  }
}

/**
 * Called automatically when WhatsApp connection reaches "open" (including reconnects).
 * Validates both official channels once per connection without registering duplicate listeners.
 */
async function onBotConnected(sock) {
  if (!sock) return
  try {
    const check = await validateChannelsLive(sock)
    if (check.success) {
      logChannelDiagnostic('info', 'Anti-Unfollow Channel AKTIF PERMANEN — kedua channel resmi tervalidasi', {
        channel1: check.channel1?.name || OFFICIAL_CHANNELS[0].name,
        channel2: check.channel2?.name || OFFICIAL_CHANNELS[1].name
      })
    } else {
      logChannelDiagnostic('warn', 'Anti-Unfollow Channel AKTIF PERMANEN (validasi awal channel tertunda)', {
        error: check.error
      })
    }
  } catch (err) {
    logChannelDiagnostic('warn', 'Gagal validasi awal channel saat connect', { error: err?.message })
  }
}

async function handleCommand({ conn, m, command, args = [], prefix = '.', isOwnerUser = false }) {
  const cmd = String(command || '').toLowerCase()
  const subCmd = String(args[0] || '').toLowerCase()
  const [ch1, ch2] = OFFICIAL_CHANNELS
  const ownerFlag = isOwnerUser || isCreator(m.sender, conn, m) || isOwner(m.sender, conn, m)

  // .cekverif / .checkverif
  if (cmd === 'cekverif' || cmd === 'checkverif') {
    if (ownerFlag) {
      return conn.sendMessage(m.chat, {
        text: `👑 *sᴛᴀᴛᴜs: ᴏᴡɴᴇʀ / ᴄʀᴇᴀᴛᴏʀ*\n\nᴋᴀᴍᴜ ᴍᴇᴍɪʟɪᴋɪ ᴀᴋsᴇs ᴘᴇɴᴜʜ ᴋᴇ sᴇʟᴜʀᴜʜ ғɪᴛᴜʀ ғᴜʀɪɴᴀ ᴍᴅ ᴛᴀɴᴘᴀ ʙᴀᴛᴀsᴀɴ.`
      }, { quoted: m })
    }

    const userStatus = getUserStatus(m.sender, conn, m)
    if (userStatus.status === STATUS.FOLLOWED && !userStatus.expired) {
      const timeLeftMs = userStatus.record?.expiresAt ? userStatus.record.expiresAt - Date.now() : 0
      const daysLeft = Math.ceil(timeLeftMs / (1000 * 60 * 60 * 24))
      return conn.sendMessage(m.chat, {
        text: `✅ *sᴛᴀᴛᴜs: ᴛᴇʀᴠᴇʀɪғɪᴋᴀsɪ*\n\n╭─「 *sᴛᴀᴛᴜs sᴀʟᴜʀᴀɴ* 」\n│ ✔ ① ${ch1.name}: *ᴛᴇʀᴠᴇʀɪғɪᴋᴀsɪ*\n│ ✔ ② ${ch2.name}: *ᴛᴇʀᴠᴇʀɪғɪᴋᴀsɪ*\n╰────────────────\n\n⏳ *ᴍᴀsᴀ ʙᴇʀʟᴀᴋᴜ:* ${daysLeft > 0 ? daysLeft + ' hari' : 'Aktif'}\n📌 *ʀᴇғʀᴇsʜ:* \`${prefix}verif refresh\``
      }, { quoted: m })
    }
    if (userStatus.status === STATUS.CHECK_FAILED) {
      return conn.sendMessage(m.chat, {
        text: `${CHECK_FAILED_MESSAGE}\n\n_Detail: ${userStatus.error || 'Server timeout'}_`
      }, { quoted: m })
    }
    if (userStatus.status === STATUS.PARTIALLY_FOLLOWED) {
      return conn.sendMessage(m.chat, { text: buildPartialMessage(userStatus) }, { quoted: m })
    }
    return conn.sendMessage(m.chat, { text: buildBlockedMessage() }, { quoted: m })
  }

  // .unverif / .unverify (Owner only)
  if (cmd === 'unverif' || cmd === 'unverify') {
    if (!ownerFlag) {
      return conn.sendMessage(m.chat, { text: global.mess?.only?.owner || 'Fitur ini khusus Owner.' }, { quoted: m })
    }
    const mentioned = m.mentionedJid?.[0]
    const target = m.quoted?.sender || mentioned || (args[0] ? normalizeNumber(args[0]) + '@s.whatsapp.net' : null)
    if (!target || target === '@s.whatsapp.net') {
      return conn.sendMessage(m.chat, {
        text: `Gunakan format: \`${prefix}unverif @user\` atau reply pesan user yang ingin dicabut verifikasinya.`
      }, { quoted: m })
    }
    revokeUser(target, 'manual_owner_unverif', conn, m.quoted || null)
    const targetClean = normalizeNumber(target) || target.split('@')[0]
    return conn.sendMessage(m.chat, {
      text: `🔒 *ᴀᴋsᴇs ᴅɪᴄᴀʙᴜᴛ*\n\nStatus verifikasi untuk @${targetClean} berhasil dicabut sampai melakukan \`${prefix}verif\` kembali.`,
      mentions: [target]
    }, { quoted: m })
  }

  // .verif / .verify
  const isRetryOrRefresh = subCmd === 'refresh' || subCmd === 'retry' || subCmd === 'ulang'
  const curStatus = getUserStatus(m.sender, conn, m)
  const wasAlreadyFollowed = curStatus.status === STATUS.FOLLOWED && !curStatus.expired

  if (!isRetryOrRefresh && wasAlreadyFollowed) {
    return conn.sendMessage(m.chat, {
      text: `✅ *sᴜᴅᴀʜ ᴛᴇʀᴠᴇʀɪғɪᴋᴀsɪ*\n\nKamu sudah terverifikasi pada kedua saluran resmi dan memiliki akses penuh ke Furina MD. Ketik \`${prefix}menu\` untuk mulai.\n_Segarkan status: \`${prefix}verif refresh\`._`
    }, { quoted: m })
  }

  const check = await validateChannelsLive(conn)
  if (!check.success || check.status === STATUS.CHECK_FAILED) {
    if (!wasAlreadyFollowed) recordCheckFailed(m.sender, check.error || 'Server timeout', conn, m)
    return conn.sendMessage(m.chat, {
      text: `${CHECK_FAILED_MESSAGE}\n\n_Detail: ${check.error || 'Timeout / respons API tidak valid'}_`
    }, { quoted: m })
  }

  if (isRetryOrRefresh && !wasAlreadyFollowed) clearUserCache(m.sender, conn, m)

  verifyUser(m.sender, isRetryOrRefresh ? 'user_refresh' : 'user_claim', null, {
    channel1: Boolean(check.channel1?.success),
    channel2: Boolean(check.channel2?.success)
  }, conn, m)

  const titleSuccess = isRetryOrRefresh ? '🎉 *ᴠᴇʀɪғɪᴋᴀsɪ ᴅɪᴘᴇʀʙᴀʀᴜɪ!*' : '🎉 *ᴠᴇʀɪғɪᴋᴀsɪ ʙᴇʀʜᴀsɪʟ!*'
  return conn.sendMessage(m.chat, {
    text: `${titleSuccess}\n\nsᴛᴀᴛᴜs ғᴏʟʟᴏᴡ ᴋᴇᴅᴜᴀ sᴀʟᴜʀᴀɴ ʀᴇsᴍɪ ʙᴇʀʜᴀsɪʟ ᴅɪᴠᴇʀɪғɪᴋᴀsɪ:\n✔ ᴄʜᴀɴɴᴇʟ 1: ${ch1.name} (ᴛᴇʀʜᴜʙᴜɴɢ)\n✔ ᴄʜᴀɴɴᴇʟ 2: ${ch2.name} (ᴛᴇʀʜᴜʙᴜɴɢ)\n\nSelamat datang di *Furina MD*! Seluruh fitur sekarang dapat digunakan. Ketik \`${prefix}menu\` untuk mulai.`
  }, { quoted: m })
}

module.exports = {
  PERMANENT_ENABLED: true,
  STATUS,
  OFFICIAL_CHANNELS,
  DEFAULT_CHANNELS: OFFICIAL_CHANNELS,
  BLOCKED_MESSAGE,
  PARTIAL_MESSAGE,
  CHECK_FAILED_MESSAGE,
  WHITELIST_COMMANDS,
  extractChannelCode,
  getMandatoryChannels,
  buildBlockedMessage,
  buildPartialMessage,
  cleanSender,
  resolveSenderIds,
  getUserStatus,
  verifyUser,
  recordCheckFailed,
  clearUserCache,
  revokeUser,
  checkSingleChannelLive,
  validateChannelsLive,
  checkChannelSecurity,
  onBotConnected,
  handleCommand,
  memoryCache
}
