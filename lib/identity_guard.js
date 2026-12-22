/**
 * lib/identity_guard.js — Identity & Role Resolution for Furina MD
 * Adapted from SC Mornye for Furina MD's owner/creator/premium configuration.
 */
'use strict'

const fs = require('fs')
const path = require('path')

const DB_DIR = path.resolve(__dirname, '..', 'database')

function normalizeNumber(input) {
  if (!input) return ''
  let s = String(input).trim()
  if (!s) return ''
  if (s.includes('@')) s = s.split('@')[0]
  if (s.includes(':')) s = s.split(':')[0]
  s = s.replace(/[^0-9]/g, '')
  if (!s) return ''
  if (s.startsWith('0')) s = '62' + s.slice(1)
  return s
}

function readJsonArraySafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return []
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function getConfiguredOwners() {
  const set = new Set()
  const add = (v) => {
    const n = normalizeNumber(v)
    if (n) set.add(n)
  }

  if (Array.isArray(global.owner)) global.owner.forEach(add)
  else if (global.owner) add(global.owner)

  if (Array.isArray(global.ownerNumber)) global.ownerNumber.forEach(add)
  else if (global.ownerNumber) add(global.ownerNumber)

  if (global.ownernomer) add(global.ownernomer)
  if (global.ownernumber) add(global.ownernumber)
  if (global.creator) add(global.creator)

  for (const entry of readJsonArraySafe(path.join(DB_DIR, 'owner.json'))) {
    if (typeof entry === 'string' || typeof entry === 'number') add(entry)
    else if (entry && typeof entry === 'object') add(entry.id || entry.number || entry.jid)
  }

  return set
}

function resolveCandidateNumbers(sender, conn = null, m = null) {
  const nums = new Set()
  const add = (raw) => {
    if (!raw) return
    const str = String(raw).trim()
    if (!str || str.endsWith('@g.us') || str.endsWith('@newsletter') || str === 'status@broadcast') return
    const n = normalizeNumber(str)
    if (n) nums.add(n)
    if (str.endsWith('@lid') && conn?.store?.contacts?.[str]) {
      const c = conn.store.contacts[str]
      const mapped = normalizeNumber(c.id || c.phoneNumber || c.jid)
      if (mapped) nums.add(mapped)
    }
  }

  add(sender)
  add(m?.sender)
  add(m?.key?.participantAlt)
  add(m?.key?.remoteJidAlt)
  add(m?.key?.participant)
  add(m?.participant)
  if (!m?.isGroup && m?.key?.remoteJid) add(m.key.remoteJid)

  return [...nums]
}

function isCreator(sender, conn = null, m = null) {
  if (m?.key?.fromMe || m?.isCreator) return true
  const botNum = normalizeNumber(conn?.user?.id || global.botnumber)
  const owners = getConfiguredOwners()
  const candidates = resolveCandidateNumbers(sender, conn, m)
  return candidates.some(n => (botNum && n === botNum) || owners.has(n))
}

function isOwner(sender, conn = null, m = null) {
  if (m?.isOwner) return true
  return isCreator(sender, conn, m)
}

function isPremium(sender, conn = null, m = null) {
  if (isOwner(sender, conn, m)) return true
  const premSet = new Set()
  for (const entry of readJsonArraySafe(path.join(DB_DIR, 'premium.json'))) {
    if (typeof entry === 'string' || typeof entry === 'number') {
      const n = normalizeNumber(entry)
      if (n) premSet.add(n)
    } else if (entry && typeof entry === 'object') {
      const n = normalizeNumber(entry.id || entry.number || entry.jid)
      if (n) premSet.add(n)
    }
  }
  const candidates = resolveCandidateNumbers(sender, conn, m)
  return candidates.some(n => premSet.has(n))
}

module.exports = {
  normalizeNumber,
  getConfiguredOwners,
  resolveCandidateNumbers,
  isCreator,
  isOwner,
  isPremium
}
