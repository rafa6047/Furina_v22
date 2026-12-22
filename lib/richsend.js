/**
 * lib/richsend.js — Unified Rich HTML Sender for Furina MD (cantarelllaa)
 * Migrated & adapted from SC Mornye (assets/lib/richsend.js).
 */
'use strict'

const crypto = require('crypto')
const richfix = require('./richfix')

const CAPS = [34, 58, 29, 1, 67, 60, 55, 8]
const respId = () => crypto.randomUUID ? crypto.randomUUID() : `${crypto.randomBytes(4).toString('hex')}-${crypto.randomBytes(2).toString('hex')}-4${crypto.randomBytes(2).toString('hex').slice(1)}-a${crypto.randomBytes(2).toString('hex').slice(1)}-${crypto.randomBytes(6).toString('hex')}`

function buildQuotedContext(quoted) {
  if (!quoted || !quoted.key || !quoted.message) return {}
  return {
    stanzaId: quoted.key.id,
    participant: quoted.key.participant || quoted.sender,
    remoteJid: quoted.chat || quoted.key.remoteJid,
    quotedMessage: quoted.message
  }
}

function buildPayload(html, label, botJid, quoted, options = {}) {
  const q = buildQuotedContext(quoted)
  const primitiveType = options.primitiveType || 'GenAIaeacdsnwHtmlPrimitive'
  const trustedSources = Array.isArray(options.trustedSources) ? options.trustedSources : []

  const unifiedJson = {
    response_id: respId(),
    sections: [{
      view_model: {
        __typename: 'GenAISingleLayoutViewModel',
        primitive: {
          __typename: primitiveType,
          payload: html,
          trusted_sources: trustedSources
        }
      }
    }]
  }

  if (options.embeddedScreens) {
    unifiedJson.embedded_screens = options.embeddedScreens
  }

  const botMetadata = options.useVerification
    ? { verificationMetadata: richfix.verificationMetadata(), capabilityMetadata: { capabilities: CAPS } }
    : { capabilityMetadata: { capabilities: CAPS } }

  return {
    messageContextInfo: {
      deviceListMetadata: {},
      deviceListMetadataVersion: 2,
      botMetadata
    },
    botForwardedMessage: {
      message: {
        richResponseMessage: {
          messageType: 1,
          submessages: [{ messageType: 2, messageText: String(label || 'Furina MD').slice(0, 120) }],
          unifiedResponse: {
            data: Buffer.from(richfix.stringifyEscaped(unifiedJson)).toString('base64')
          },
          contextInfo: {
            forwardingScore: 1,
            isForwarded: true,
            forwardedAiBotMessageInfo: { botJid },
            forwardOrigin: 4,
            ...q
          }
        }
      }
    }
  }
}

async function sendHtml(sock, jid, html, opts = {}) {
  richfix.install(sock)
  const label = String(opts.label || 'Furina MD').slice(0, 120)
  const botJid = opts.botJid || global.uiBotJid || '867051314767696@bot'
  const id = richfix.newId(sock)
  const payload = buildPayload(html, label, botJid, opts.quoted, opts)
  const relayOpts = { messageId: id }
  if (opts.additionalNodes) relayOpts.additionalNodes = opts.additionalNodes
  await sock.relayMessage(jid, payload, relayOpts)
  return { key: { remoteJid: jid, fromMe: true, id }, message: payload }
}

async function sendMultiTabHtml(sock, jid, tabs, opts = {}) {
  richfix.install(sock)
  const label = String(opts.label || 'Furina MD Mini Games').slice(0, 120)
  const botJid = opts.botJid || global.uiBotJid || '867051314767696@bot'
  const id = richfix.newId(sock)
  const q = buildQuotedContext(opts.quoted)

  const buttonItems = tabs.map((tab, i) => ({
    label: tab.label,
    screen_id: `tab_${i}`
  }))

  const embedded_screens = {}
  tabs.forEach((tab, i) => {
    embedded_screens[`tab_${i}`] = {
      sections: [{
        view_model: {
          __typename: 'GenAISingleLayoutViewModel',
          primitive: {
            __typename: 'GenAIaeacdsnwHtmlPrimitive',
            payload: tab.html,
            trusted_sources: []
          }
        }
      }]
    }
  })

  const unifiedJson = {
    response_id: respId(),
    sections: [{
      view_model: {
        __typename: 'GenAISingleLayoutViewModel',
        primitive: {
          __typename: 'GenAIaeacdsnwHtmlPrimitive',
          payload: tabs[0]?.html || '',
          trusted_sources: []
        }
      }
    }],
    embedded_screens,
    buttons: buttonItems
  }

  const payload = {
    messageContextInfo: {
      deviceListMetadata: {},
      deviceListMetadataVersion: 2,
      botMetadata: {
        capabilityMetadata: { capabilities: CAPS },
        verificationMetadata: richfix.verificationMetadata()
      }
    },
    botForwardedMessage: {
      message: {
        richResponseMessage: {
          messageType: 1,
          submessages: [{ messageType: 2, messageText: label }],
          unifiedResponse: {
            data: Buffer.from(richfix.stringifyEscaped(unifiedJson)).toString('base64')
          },
          contextInfo: {
            forwardingScore: 1,
            isForwarded: true,
            forwardedAiBotMessageInfo: { botJid },
            forwardOrigin: 4,
            ...q
          }
        }
      }
    }
  }

  const additionalNodes = [{
    tag: 'biz',
    attrs: {},
    content: [{
      tag: 'interactive',
      attrs: { type: 'native_flow', v: '1' },
      content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }]
    }]
  }]

  await sock.relayMessage(jid, payload, { messageId: id, additionalNodes })
  return { key: { remoteJid: jid, fromMe: true, id }, message: payload }
}

module.exports = { sendHtml, sendMultiTabHtml, buildPayload }
