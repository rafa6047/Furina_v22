/**
 * lib/richfix.js — Bypass tombol "Unduh" untuk semua pesan Rich HTML / AI Rich di WhatsApp
 * Migrated & adapted from SC Mornye (assets/lib/richfix.js) for Furina MD (cantarelllaa).
 */
'use strict'

const crypto = require('crypto')

let baileys = null
try { baileys = require('cantarelllaa') } catch {}

function newId(sock) {
  try {
    if (baileys && typeof baileys.generateMessageIDV2 === 'function') return baileys.generateMessageIDV2(sock?.user?.id)
    if (baileys && typeof baileys.generateMessageID === 'function') return baileys.generateMessageID()
  } catch {}
  return '3EB0' + crypto.randomBytes(14).toString('hex').toUpperCase()
}

const stringifyEscaped = (obj) =>
  JSON.stringify(obj).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))

function verificationMetadata() {
  const blob = (tag, size) =>
    Buffer.concat([Buffer.from(tag), crypto.randomBytes(Math.max(0, size - tag.length))]).toString('base64')
  return {
    proofs: [{
      version: 1,
      useCase: 1,
      signature: blob('Furina MD.RichSignature', 64),
      certificateChain: [blob('Furina MD.RichCertificate', 684), blob('Furina MD.RichCertificate', 892)]
    }]
  }
}

function richOf(message) {
  const r = message && message.botForwardedMessage && message.botForwardedMessage.message && message.botForwardedMessage.message.richResponseMessage
  if (!r || !r.unifiedResponse) return null
  const d = r.unifiedResponse.data
  return d && d.length ? r : null
}

function editTargetOf(message) {
  const p = message && message.botForwardedMessage && message.botForwardedMessage.message && message.botForwardedMessage.message.protocolMessage
  return p && p.key ? p.key.id : null
}

function buildEdit(jid, id, message) {
  return {
    botForwardedMessage: {
      message: {
        protocolMessage: { key: { remoteJid: jid, fromMe: true, id }, type: 14, editedMessage: message }
      }
    }
  }
}

const enabled = () => global.richAutoRender !== false

function install(sock) {
  if (!sock || sock.__richfix || typeof sock.relayMessage !== 'function') return sock
  sock.__richfix = true
  const orig = sock.relayMessage.bind(sock)
  const pending = new Map()

  sock.relayMessage = async function relayMessage(jid, message, opts = {}) {
    const target = editTargetOf(message)
    if (target && pending.has(target)) {
      clearTimeout(pending.get(target))
      pending.delete(target)
    }

    const res = await orig(jid, message, opts)

    try {
      if (enabled() && !opts.__noBypass && richOf(message)) {
        const id = (opts && opts.messageId) || (typeof res === 'string' ? res : null)
        if (id && !pending.has(id)) {
          const t = setTimeout(() => {
            pending.delete(id)
            orig(jid, buildEdit(jid, id, message), { messageId: newId(sock), __noBypass: true })
              .catch((err) => console.log('[RICHFIX] edit bypass gagal:', err.message))
          }, 250)
          if (t.unref) t.unref()
          pending.set(id, t)
          if (pending.size > 200) pending.delete(pending.keys().next().value)
        }
      }
    } catch (err) {
      console.log('[RICHFIX]', err.message)
    }
    return res
  }
  return sock
}

module.exports = { install, newId, stringifyEscaped, verificationMetadata, buildEdit, richOf }
