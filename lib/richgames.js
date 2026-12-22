/**
 * lib/richgames.js — Unified Rich HTML Game Registry & Dispatcher for Furina MD
 * Migrated from SC Mornye (46 interactive HTML/JS games).
 * Zero conflicts with existing Furina commands; uses lib/richsend.js + lib/richfix.js for instant rendering.
 */
'use strict'

const fs = require('fs')
const path = require('path')
const richsend = require('./richsend')
const richfix = require('./richfix')

const GAMES_DIR = path.resolve(__dirname, 'richgames')
const MANIFEST_PATH = path.join(GAMES_DIR, '_manifest.json')

let _manifest = null
function getManifest() {
  if (!_manifest) {
    try {
      _manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))
    } catch {
      _manifest = {}
    }
  }
  return _manifest
}

// Command alias -> manifest key mapping (carefully checked against all 2,211 Furina.js cases to prevent conflicts)
const GAME_ALIASES = {
  // Multi-game & Arcade bundles
  allgame: 'allgame',
  minigames: 'mornyegames',
  furinagames: 'mornyegames',
  gamelive: 'gamelive',
  arcade5: 'games5in1',

  // Strategy & Board
  battleship: 'battleship',
  bs: 'battleship',
  battleshipmp: 'battleshipmp',
  bsmp: 'battleshipmp',
  quoridor: 'quoridormp',
  quoridormp: 'quoridormp',
  qmp: 'quoridormp',
  mahjong: 'mahjong',
  mjong: 'mahjong',
  chesshtml: 'chess_fa',
  caturhtml: 'chess_fa',
  minichess: 'chess_html',
  xozo: 'xozo',
  ttthtml: 'ttt_fa',
  ttchtml: 'ttc_html',

  // Action, Runner & Platformer
  angrybirds: 'angrybirds',
  angrybird: 'angrybirds',
  abirds: 'angrybirds',
  balap: 'balap',
  turborace: 'balap',
  racing: 'balap',
  dino: 'dino_fa',
  dinogame: 'dino_html',
  dinorunner: 'dino_fa',
  geometrydash: 'geometrydash',
  gd: 'geometrydash',
  gdmini: 'geometrydash',
  kjzo: 'kjzo',
  chaserunner: 'kjzo',
  mbim: 'mbim_html',
  highway: 'mbim_html',
  mortalkombat: 'mortalkombat',
  mk: 'mortalkombat',
  pacman: 'pacman',
  pac: 'pacman',
  plane: 'plane_html',
  spacerush: 'plane_html',
  sonik: 'sonik',
  sonic: 'sonik',
  speedydash: 'speedydash',
  zonicv2: 'zonicv2',
  sonicv2: 'zonicv2',
  stickman: 'stickman',
  stickgame: 'stickman',
  supermario: 'supermario',
  mario: 'supermario',
  birdhtml: 'bird_html',

  // Puzzle & Brain
  blockblast: 'blockblast',
  blockgame: 'blockblast',
  blockpuzzle: 'blockblast',
  colorblock: 'colorblock',
  colorblockpuzzle: 'colorblock',
  cbp: 'colorblock',
  memorymatch: 'memorymatch',
  mmatch: 'memorymatch',
  minesweeper: 'minesweeper',
  sweeper: 'minesweeper',
  pixzo: 'pixzo',
  pixelmaze: 'pixzo',
  tetrishtml: 'tetris_fa',
  ttsgame: 'tts',
  crossword: 'tts',
  tekatekisilang: 'tts',
  wordle: 'wordlelive',
  wordlelive: 'wordlelive',
  typinglive: 'typinglive',
  destroylive: 'destroylive',

  // Casino / Creative / Misc
  fruitslot: 'fruitslot',
  slotui: 'slotui',
  slot2: 'slot2',
  pinzo: 'pinzo',
  piano7: 'pinzo',
  paintlive: 'paintlive',
  rodalive: 'rodalive',
  isekaihtml: 'isekailive',
  isekailive: 'isekailive'
}

const CATALOG_COMMANDS = new Set(['richgames', 'gamelist', 'htmlgame', 'htmlgames', 'minigamelist'])

function isRichGameCommand(cmd) {
  const c = String(cmd || '').toLowerCase()
  return CATALOG_COMMANDS.has(c) || Object.prototype.hasOwnProperty.call(GAME_ALIASES, c)
}

function getAllCommandNames() {
  return [...CATALOG_COMMANDS, ...Object.keys(GAME_ALIASES)]
}

function buildCatalogText(prefix = '.') {
  return `🎮 *FURINA MD — RICH HTML GAMES*

*🕹️ Arcade & Multi-Game:*
• \`${prefix}allgame\` — 3-in-1 (Dino, TTT, Doom)
• \`${prefix}minigames\` — Koleksi Mini Games
• \`${prefix}gamelive\` — 4-in-1 (2048, Snake, XO, Tebak)
• \`${prefix}arcade5\` — 5-in-1 Arcade

*♟️ Board & Multiplayer:*
• \`${prefix}battleship\` / \`${prefix}battleshipmp\` — Battleship (2P / MP)
• \`${prefix}quoridor\` — Quoridor Maze Race MP
• \`${prefix}mahjong\` — Mahjong Tile Match
• \`${prefix}chesshtml\` / \`${prefix}minichess\` — Chess Rich HTML
• \`${prefix}xozo\` / \`${prefix}ttthtml\` — Tic-Tac-Toe Rich HTML

*🏃 Action & Platformer:*
• \`${prefix}dino\` / \`${prefix}dinogame\` — Dino Runner
• \`${prefix}angrybirds\` — Angry Birds
• \`${prefix}balap\` / \`${prefix}mbim\` — Turbo Race / Highway Rush
• \`${prefix}plane\` — Space Rush
• \`${prefix}geometrydash\` — Geometry Dash
• \`${prefix}supermario\` — Super Mario
• \`${prefix}mortalkombat\` — Mortal Kombat
• \`${prefix}pacman\` — Pac-Man
• \`${prefix}sonik\` / \`${prefix}speedydash\` / \`${prefix}zonicv2\` — Sonic / Zonic V2
• \`${prefix}kjzo\` — Chase Runner
• \`${prefix}stickman\` — Stickman Action

*🧩 Puzzle & Casual:*
• \`${prefix}blockblast\` — Block Blast
• \`${prefix}colorblock\` — Color Block Puzzle
• \`${prefix}minesweeper\` — Minesweeper
• \`${prefix}memorymatch\` — Memory Match
• \`${prefix}tetrishtml\` — Tetris Rich HTML
• \`${prefix}ttsgame\` / \`${prefix}crossword\` — Teka-Teki Silang
• \`${prefix}pixzo\` — Pixel Maze
• \`${prefix}wordle\` — Wordle Live
• \`${prefix}typinglive\` — Typing Speed Test
• \`${prefix}destroylive\` — Destroy Blocks

*🎰 Casino & Lainnya:*
• \`${prefix}fruitslot\` / \`${prefix}slotui\` / \`${prefix}slot2\` — Fruit Slot HTML
• \`${prefix}pinzo\` — Piano 7 Keys
• \`${prefix}paintlive\` — Pixel Paint
• \`${prefix}rodalive\` — Roda Keberuntungan
• \`${prefix}isekaihtml\` — Anime Isekai Mini-RPG

_Langsung dimainkan di dalam chat WhatsApp!_`
}

function brandHtml(html, playerName = 'Player') {
  return String(html || '')
    .replace(/×\s*-\s*Mornye\s*(?:&lt;\/&gt;|<\/>)/gi, 'Furina MD')
    .replace(/SC\s*Mornye/gi, 'Furina MD')
    .replace(/\{\{PLAYER_NAME\}\}/g, String(playerName || 'Player').replace(/[<>"'&]/g, ''))
}

async function handleRichGame({ sock, m, command, prefix = '.', pushname = 'Player' }) {
  const cmd = String(command || '').toLowerCase()

  if (CATALOG_COMMANDS.has(cmd)) {
    return sock.sendMessage(m.chat, { text: buildCatalogText(prefix) }, { quoted: m })
  }

  const gameKey = GAME_ALIASES[cmd]
  if (!gameKey) return false

  const manifest = getManifest()
  const entry = manifest[gameKey]
  if (!entry || !entry.file) {
    await sock.sendMessage(m.chat, { text: `❌ Game \`${cmd}\` tidak ditemukan di manifest Rich HTML.` }, { quoted: m })
    return true
  }

  const filePath = path.join(GAMES_DIR, entry.file)
  if (!fs.existsSync(filePath)) {
    await sock.sendMessage(m.chat, { text: `❌ File game \`${entry.file}\` tidak ditemukan.` }, { quoted: m })
    return true
  }

  try {
    richfix.install(sock)
    if (entry.type === 'multitab') {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'))
      const brandedStr = brandHtml(JSON.stringify(raw), pushname)
      const decoded = JSON.parse(brandedStr)
      const label = brandHtml(entry.label || 'Furina MD Mini Games', pushname)
      const botJid = global.uiBotJid || '867051314767696@bot'
      const id = richfix.newId(sock)
      const q = m && m.key && m.message ? {
        stanzaId: m.key.id,
        participant: m.key.participant || m.sender,
        remoteJid: m.chat || m.key.remoteJid,
        quotedMessage: m.message
      } : {}

      const payload = {
        messageContextInfo: {
          deviceListMetadata: {},
          deviceListMetadataVersion: 2,
          botMetadata: {
            capabilityMetadata: { capabilities: [34, 58, 29, 1, 67, 60, 55, 8] },
            verificationMetadata: richfix.verificationMetadata()
          }
        },
        botForwardedMessage: {
          message: {
            richResponseMessage: {
              messageType: 1,
              submessages: [{ messageType: 2, messageText: label }],
              unifiedResponse: {
                data: Buffer.from(richfix.stringifyEscaped(decoded)).toString('base64')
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

      await sock.relayMessage(m.chat, payload, { messageId: id, additionalNodes })
      return true
    }

    const htmlRaw = fs.readFileSync(filePath, 'utf8')
    const html = brandHtml(htmlRaw, pushname)
    const label = brandHtml(entry.label || `Furina MD — ${cmd.toUpperCase()}`, pushname)

    await richsend.sendHtml(sock, m.chat, html, {
      label,
      quoted: m,
      primitiveType: entry.primitiveType || 'GenAIaeacdsnwHtmlPrimitive',
      trustedSources: entry.trustedSources || []
    })
    return true
  } catch (err) {
    console.error(`[RICHGAMES:${cmd}] Error:`, err.message)
    await sock.sendMessage(m.chat, { text: `❌ Gagal mengirim game Rich HTML \`${cmd}\`: ${err.message}` }, { quoted: m })
    return true
  }
}

module.exports = {
  GAME_ALIASES,
  CATALOG_COMMANDS,
  isRichGameCommand,
  getAllCommandNames,
  buildCatalogText,
  handleRichGame,
  getManifest
}
