require('./settings')
const { modul } = require('./module');
const moment = require('moment-timezone');
const { chat: geminiChat } = require('./scrape/gemmy');
const { baileys, boom, chalk, fs, figlet, FileType, path, pino, process, PhoneNumber, axios, yargs, _ } = modul;
const { Boom } = boom
const {
	default: makeWASocket,
	BufferJSON,
	DisconnectReason,
	makeInMemoryStore,
	useMultiFileAuthState,
	delay,
	generateForwardMessageContent,
    prepareWAMessageMedia,
    generateWAMessageFromContent,
    generateMessageID,
    downloadContentFromMessage,
    jidDecode,
    makeCacheableSignalKeyStore,
    getAggregateVotesInPollMessage,
    Browsers,
    proto
} = require("cantarelllaa")
const crypto = require('crypto')
const cfonts = require('cfonts');
const { color, bgcolor } = require('./lib/color')
const { TelegraPh } = require('./lib/uploader')
const NodeCache = require("node-cache")
const { exec } = require('child_process');
const canvafy = require("canvafy")
const {
     loadModule
     } = require('./lib/functions');
const { 
  addSewaGroup, 
  checkSewaGroup, 
  getSewaPosition, 
  msToDate, 
  expiredCheck, 
  remindSewa, 
  getGcName 
} = require('./lib/sewa')
global.sewa = JSON.parse(fs.readFileSync('./database/sewa.json'))
let autoCloseDB = JSON.parse(fs.readFileSync('./database/autoco.json'));
function saveAutoClose() {
    fs.writeFileSync('./database/autoco.json', JSON.stringify(autoCloseDB, null, 2))}
const { parsePhoneNumber } = require("libphonenumber-js")
let _welcome = JSON.parse(fs.readFileSync('./database/welcome.json'))
let _left = JSON.parse(fs.readFileSync('./database/left.json'))
const Pino = require("pino")
const { randomBytes } = require('crypto')
const readline = require("readline")
const colors = require('colors')
const { start } = require('./lib/spinner')
const { uncache, nocache } = require('./lib/loader')
const { imageToWebp, videoToWebp, writeExifImg, writeExifVid } = require('./lib/exif')
const { toAudio, toPTT } = require('./lib/converter')
const richfix = require('./lib/richfix')
const channelSecurity = require('./lib/channel_security')
const { smsg, isUrl, generateMessageTag, getBuffer, getSizeMedia, fetchJson, await, sleep, reSize } = require('./lib/myfunc')

const prefix = '.'
let phoneNumber = "6283166570663"
global.db = JSON.parse(fs.readFileSync('./database/database.json'))
if (global.db) global.db = {
sticker: {},
database: {}, 
groups: {}, 
game: {},
others: {},
users: {},
chats: {},
settings: {},
...(global.db || {})
}
const pairingCode = !!phoneNumber || process.argv.includes("--pairing-code")

const useMobile = process.argv.includes("--mobile")
const owner = JSON.parse(fs.readFileSync('./database/owner.json'))

const store = makeInMemoryStore({ logger: pino().child({ level: 'silent', stream: 'store' }) })

const WA_WEB_VERSION = Object.freeze([2, 3000, 1058029178])
const MAX_PAIRING_RETRIES = 5
const MAX_RECONNECT_RETRIES = 10
const MAX_SENT_MESSAGE_CACHE = 500

const sentMessageCache = new Map()

function cacheSentMessage(key, message) {
    if (!key?.id || !message) return
    const cacheKey = `${key.remoteJid || ''}:${key.id}`
    sentMessageCache.set(cacheKey, message)
    if (sentMessageCache.size > MAX_SENT_MESSAGE_CACHE) {
        const oldestKey = sentMessageCache.keys().next().value
        if (oldestKey) sentMessageCache.delete(oldestKey)
    }
}

async function lookupStoredMessage(key) {
    if (!key?.id) return undefined
    const cacheKey = `${key.remoteJid || ''}:${key.id}`
    if (sentMessageCache.has(cacheKey)) {
        return sentMessageCache.get(cacheKey)
    }
    try {
        if (store && typeof store.loadMessage === 'function' && key.remoteJid) {
            const loaded = await store.loadMessage(key.remoteJid, key.id)
            if (loaded?.message) return loaded.message
        }
    } catch {}
    return undefined
}

function isValidRecipientJid(jid) {
    if (typeof jid !== 'string') return false
    const trimmed = jid.trim()
    if (!trimmed) return false
    return /^[^@\s]+@(s\.whatsapp\.net|g\.us|lid|newsletter|broadcast)$/.test(trimmed)
}

function sanitizeSendOptions(options) {
    if (!options || typeof options !== 'object') return {}
    const clean = { ...options }
    // Hapus opsi usang/non-standar yang tidak valid di protokol Baileys modern
    if ('userAgent' in clean) delete clean.userAgent
    // Validasi quoted message: harus memiliki key (remoteJid & id) serta message
    if ('quoted' in clean) {
        const q = clean.quoted
        const validQuoted = Boolean(
            q &&
            typeof q === 'object' &&
            q.key &&
            typeof q.key.id === 'string' &&
            q.key.id.length > 0 &&
            typeof q.key.remoteJid === 'string' &&
            q.key.remoteJid.length > 0 &&
            q.message &&
            typeof q.message === 'object'
        )
        if (!validQuoted) {
            delete clean.quoted
        }
    }
    return clean
}

function unwrapMessageContainer(rawMessage) {
    let msg = rawMessage
    let depth = 0
    while (msg && typeof msg === 'object' && depth < 5) {
        depth++
        if (msg.ephemeralMessage?.message) {
            msg = msg.ephemeralMessage.message
            continue
        }
        if (msg.viewOnceMessage?.message) {
            msg = msg.viewOnceMessage.message
            continue
        }
        if (msg.viewOnceMessageV2?.message) {
            msg = msg.viewOnceMessageV2.message
            continue
        }
        if (msg.viewOnceMessageV2Extension?.message) {
            msg = msg.viewOnceMessageV2Extension.message
            continue
        }
        if (msg.documentWithCaptionMessage?.message) {
            msg = msg.documentWithCaptionMessage.message
            continue
        }
        break
    }
    return msg
}

function getChatTypeLabel(jid) {
    if (typeof jid !== 'string') return 'unknown'
    if (jid === 'status@broadcast') return 'status'
    if (jid.endsWith('@g.us')) return 'group'
    if (jid.endsWith('@newsletter')) return 'newsletter'
    return 'private'
}

function extractCommandName(m, cmdPrefix = '.') {
    if (!m || !m.message) return null
    const text = (typeof m.body === 'string' && m.body) || (typeof m.text === 'string' && m.text) || ''
    const trimmed = text.trim()
    if (!trimmed.startsWith(cmdPrefix)) return null
    const cmd = trimmed.slice(cmdPrefix.length).trim().split(/\s+/)[0]?.toLowerCase()
    return cmd || null
}

let activeSocket = null
let socketGeneration = 0
let isConnecting = false
let pairingInProgress = false
let pairingRequestedForGen = -1
let activePairingPhone = null
let reconnectTimer = null
let reconnectAttempts = 0
let pairingFailureCount = 0
let sewaInterval = null
let hasStartedSpinner = false
let connectionStage = 'IDLE'

// Optional test hooks (no-op in production; allows deterministic verification without mutating runtime)
let _testHooks = null
function __setTestHooks(hooks) {
    _testHooks = hooks || null
}

function validateWAWebVersionCompatibility(version = WA_WEB_VERSION, baileysMod = baileys) {
    if (
        !Array.isArray(version) ||
        version.length !== 3 ||
        version[0] !== 2 ||
        !Number.isInteger(version[1]) || version[1] < 3000 ||
        !Number.isInteger(version[2]) || Number.isNaN(version[2]) || version[2] <= 0
    ) {
        throw new Error(`[VERSION ERROR] Format versi WhatsApp Web tidak valid: ${JSON.stringify(version)}. Format wajib [2, 3000, <revision>].`)
    }

    if (!baileysMod || (typeof baileysMod.default !== 'function' && typeof baileysMod.makeWASocket !== 'function')) {
        throw new Error('[VERSION ERROR] Library Baileys (cantarelllaa) tidak mengekspor makeWASocket yang valid.')
    }

    if (typeof baileysMod.generateRegistrationNode === 'function' && typeof baileysMod.initAuthCreds === 'function') {
        const testConfig = {
            ...(baileysMod.DEFAULT_CONNECTION_CONFIG || {}),
            version: [...version],
            browser: baileysMod.Browsers ? baileysMod.Browsers.ubuntu('Chrome') : ['Ubuntu', 'Chrome', '22.04.4']
        }
        const regNode = baileysMod.generateRegistrationNode(baileysMod.initAuthCreds(), testConfig)
        const appVer = regNode?.userAgent?.appVersion
        if (
            !appVer ||
            Number(appVer.primary) !== version[0] ||
            Number(appVer.secondary) !== version[1] ||
            Number(appVer.tertiary) !== version[2]
        ) {
            throw new Error(
                `[VERSION ERROR] Versi WhatsApp Web [${version.join(', ')}] tidak kompatibel dengan Baileys terpasang (appVersion mismatch: ${JSON.stringify(appVer)}).`
            )
        }
    }

    return [...version]
}

function normalizePhoneNumber(input) {
    if (input === null || input === undefined) return null
    let cleaned = String(input).replace(/\D/g, '')
    if (!cleaned) return null
    if (cleaned.startsWith('0')) {
        cleaned = '62' + cleaned.slice(1)
    }
    if (cleaned.length < 10 || cleaned.length > 16) {
        return null
    }
    return cleaned
}

function isSocketOpen(sock) {
    if (!sock || !sock.ws) return false
    if (sock.ws.isClosed || sock.ws.isClosing) return false
    return Boolean(sock.ws.isOpen || sock.ws.socket?.readyState === 1)
}

function askQuestion(promptText) {
    if (_testHooks && typeof _testHooks.askQuestion === 'function') {
        return _testHooks.askQuestion(promptText)
    }
    return new Promise((resolve) => {
        let answered = false
        const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout,
            terminal: false
        })
        if (promptText) {
            process.stdout.write(promptText)
        }
        rl.question('', (answer) => {
            answered = true
            rl.close()
            resolve(answer)
        })
        rl.on('close', () => {
            if (!answered) resolve(null)
        })
        rl.on('SIGINT', () => {
            rl.close()
            process.exit(0)
        })
    })
}

async function resolvePairingPhoneNumber() {
    if (activePairingPhone) return activePairingPhone

    const configured = process.env.PAIRING_NUMBER || global.pairingNumber
    if (configured) {
        const normalized = normalizePhoneNumber(configured)
        if (normalized) {
            activePairingPhone = normalized
            console.log(color(`[PAIRING] Menggunakan nomor terkonfigurasi: ${activePairingPhone}`, 'cyan'))
            return activePairingPhone
        }
        console.log(color(`[PAIRING] Nomor terkonfigurasi tidak valid (${configured}), beralih ke input manual.`, 'yellow'))
    }

    connectionStage = 'AWAITING_PHONE'
    for (let attempt = 1; attempt <= 5; attempt++) {
        console.log('')
        console.log(color('Masukkan nomor WhatsApp untuk Pairing Code', 'cyan'))
        console.log(color('Contoh: 628xxxxxxxxxx', 'yellow'))
        console.log('')
        const raw = await askQuestion('Nomor: ')
        if (raw === null) {
            console.error(color('[PAIRING] Input stdin ditutup sebelum nomor dimasukkan. Membatalkan pairing.', 'red'))
            return null
        }
        const normalized = normalizePhoneNumber(raw)
        if (normalized) {
            activePairingPhone = normalized
            console.log(color(`[PAIRING] Nomor valid: ${activePairingPhone}. Menyiapkan socket WhatsApp...`, 'green'))
            return activePairingPhone
        }
        console.log(color(`[PAIRING] Nomor tidak valid ("${String(raw).trim()}"). Gunakan format internasional 10-16 digit tanpa tanda +/spasi (Contoh: 628xxxxxxxxxx).`, 'red'))
    }
    console.error(color('[PAIRING] Terlalu banyak input nomor tidak valid. Membatalkan pairing.', 'red'))
    return null
}

function cleanupActiveSocket(reasonLabel = 'cleanup') {
    if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
    }
    const oldSock = activeSocket
    activeSocket = null
    pairingInProgress = false
    if (!oldSock) return
    try {
        const events = [
            'connection.update',
            'creds.update',
            'messages.upsert',
            'messages.update',
            'contacts.update',
            'groups.update',
            'group-participants.update',
            'call'
        ]
        for (const evName of events) {
            try { oldSock.ev?.removeAllListeners?.(evName) } catch {}
        }
    } catch {}
    try {
        if (oldSock.ws && !oldSock.ws.isClosed && !oldSock.ws.isClosing) {
            oldSock.ws.close()
        }
    } catch {}
    if (global.Furina === oldSock) {
        global.Furina = null
    }
    console.log(color(`[SOCKET] Socket lama dibersihkan (${reasonLabel}).`, 'yellow'))
}

function scheduleReconnect(reasonTag, { isPairingFlow = false, immediateMs = null } = {}) {
    if (reconnectTimer) {
        console.log(color(`[RECONNECT] Reconnect sudah dijadwalkan, melewati duplikasi (${reasonTag}).`, 'yellow'))
        return false
    }

    if (isPairingFlow) {
        if (pairingFailureCount >= MAX_PAIRING_RETRIES) {
            console.error(color(`[PAIRING] Batas maksimum percobaan pairing (${MAX_PAIRING_RETRIES}x) tercapai (${reasonTag}). Menghentikan retry otomatis agar tidak terjadi loop error 428.`, 'red'))
            return false
        }
    } else {
        reconnectAttempts++
        if (reconnectAttempts > MAX_RECONNECT_RETRIES) {
            console.error(color(`[RECONNECT] Batas maksimum reconnect (${MAX_RECONNECT_RETRIES}x) tercapai (${reasonTag}). Menghentikan retry otomatis.`, 'red'))
            return false
        }
    }

    const attemptNum = isPairingFlow ? Math.max(1, pairingFailureCount) : Math.max(1, reconnectAttempts)
    const backoffMs = immediateMs !== null
        ? immediateMs
        : (_testHooks && typeof _testHooks.reconnectDelayMs === 'number'
            ? _testHooks.reconnectDelayMs
            : Math.min(15000, 2000 * attemptNum))

    console.log(color(`[RECONNECT] Menjadwalkan koneksi ulang dalam ${backoffMs}ms (alasan: ${reasonTag}, percobaan: ${attemptNum}/${isPairingFlow ? MAX_PAIRING_RETRIES : MAX_RECONNECT_RETRIES})...`, 'yellow'))
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null
        DinzID().catch((err) => {
            console.error(color(`[RECONNECT] Gagal memulai ulang DinzID: ${err?.message || err}`, 'red'))
        })
    }, backoffMs)
    return true
}

function getPairingState() {
    return {
        socketGeneration,
        hasActiveSocket: Boolean(activeSocket),
        isConnecting,
        pairingInProgress,
        pairingRequestedForGen,
        activePairingPhone,
        reconnectAttempts,
        pairingFailureCount,
        hasPendingReconnect: Boolean(reconnectTimer),
        connectionStage,
        waWebVersion: [...WA_WEB_VERSION]
    }
}

function __resetPairingStateForTests() {
    cleanupActiveSocket('test-reset')
    socketGeneration = 0
    isConnecting = false
    pairingInProgress = false
    pairingRequestedForGen = -1
    activePairingPhone = null
    reconnectAttempts = 0
    pairingFailureCount = 0
    connectionStage = 'IDLE'
    if (sewaInterval) {
        clearInterval(sewaInterval)
        sewaInterval = null
    }
    hasStartedSpinner = false
}

require('./Furina.js')
nocache('../Furina.js', module => console.log(color('[ CHANGE ]', 'green'), color(`'${module}'`, 'green'), 'Updated'))

async function DinzID() {
    if (isConnecting) {
        console.log(color('[SOCKET] Inisialisasi koneksi masih berjalan, mencegah pembuatan socket ganda.', 'yellow'))
        return activeSocket
    }

    isConnecting = true
    const currentGen = ++socketGeneration
    let pairingFallbackTimer = null

    try {
        const startupDelayMs = _testHooks && typeof _testHooks.startupDelayMs === 'number' ? _testHooks.startupDelayMs : 0
        if (startupDelayMs > 0) await delay(startupDelayMs)

        // Pastikan tidak ada socket lama yang masih terbuka sebelum membuat socket baru
        cleanupActiveSocket(`before-connect-gen-${currentGen}`)

        const authDir = (_testHooks && _testHooks.sessionDir) || `./${sessionName}`
        const authLoader = (_testHooks && _testHooks.useMultiFileAuthState) || useMultiFileAuthState
        const { saveCreds, state } = await authLoader(authDir)

        const isRegistered = Boolean(state?.creds?.registered && state?.creds?.me?.id)

        // Jika pairing sebelumnya terputus di tengah jalan (registered=false tapi creds.me terlanjur terisi),
        // reset hanya field in-memory me/pairingCode agar Baileys mengirim RegistrationNode, bukan LoginNode (penyebab 401/428 loop),
        // TANPA menghapus folder session/auth.
        if (!isRegistered && state?.creds && (state.creds.me || state.creds.pairingCode)) {
            console.log(color('[AUTH] Terdeteksi sisa state pairing belum selesai (session belum valid/terdaftar). Menormalkan state registrasi tanpa menghapus folder session.', 'yellow'))
            state.creds.me = undefined
            state.creds.pairingCode = undefined
            state.creds.registered = false
            try { await saveCreds() } catch {}
        }

        // Validasi WA Web Version yang ditentukan secara ketat — JANGAN pernah menimpa secara diam-diam dengan fetchLatestBaileysVersion()
        const targetVersion = (_testHooks && _testHooks.waWebVersionOverride !== undefined)
            ? _testHooks.waWebVersionOverride
            : WA_WEB_VERSION
        const version = validateWAWebVersionCompatibility(targetVersion, baileys)
        console.log(color(`[SYSTEM] WhatsApp Web Version: [${version.join(', ')}] (fixed, kompatibel dengan cantarelllaa)`, 'cyan'))

        // Ambil & validasi nomor telepon SEBELUM membuat socket agar WebSocket tidak timeout/tertutup saat menunggu input user!
        if (!isRegistered && pairingCode) {
            const targetPhone = await resolvePairingPhoneNumber()
            if (!targetPhone) {
                console.error(color('[PAIRING] Nomor telepon tidak tersedia. Proses koneksi dihentikan dengan aman.', 'red'))
                return null
            }
        } else if (isRegistered) {
            console.log(color(`[AUTH] Session valid ditemukan di "${authDir}" (${state.creds.me.id}). Menyambungkan langsung tanpa meminta nomor/pairing code...`, 'cyan'))
        }

        const msgRetryCounterCache = new NodeCache()
        connectionStage = 'CONNECTING'

        const socketFactory = (_testHooks && _testHooks.makeWASocket) || makeWASocket
        const Furina = socketFactory({
            version,
            logger: pino({ level: 'silent' }),
            printQRInTerminal: !pairingCode, // popping up QR in terminal log
            mobile: useMobile, // mobile api (prone to bans)
            browser: Browsers ? Browsers.ubuntu('Chrome') : [ "Ubuntu", "Chrome", "22.04.4" ],
            patchMessageBeforeSending: (message) => {
                const requiresPatch = !!(
                    message.buttonsMessage ||
                    message.templateMessage ||
                    message.listMessage
                );
                if (requiresPatch) {
                    message = {
                        viewOnceMessage: {
                            message: {
                                messageContextInfo: {
                                    deviceListMetadataVersion: 2,
                                    deviceListMetadata: {},
                                },
                                ...message,
                            },
                        },
                    };
                }
                return message;
            },
            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" }).child({ level: "fatal" })),
            },
            connectTimeoutMs: 60000,
            keepAliveIntervalMs: 30000,
            emitOwnEvents: true,
            fireInitQueries: true,
            generateHighQualityLinkPreview: true,
            syncFullHistory: false,
            markOnlineOnConnect: true,
            shouldSyncHistoryMessage: msg => {
                console.log(color(`\u001B[32mMemuat Chat [${msg.progress || 0}%]\u001B[39m`, 'blue'));
                return !!msg.syncType;
            },
            getMessage: async (key) => {
                return await lookupStoredMessage(key);
            },
            msgRetryCounterCache, // Resolve waiting messages
            maxMsgRetryCount: 3, // Batasi retry pesan agar tidak infinite loop
            defaultQueryTimeoutMs: undefined, // for this issues https://github.com/WhiskeySockets/Baileys/issues/276
        })

        activeSocket = Furina
        global.Furina = Furina
        Furina.public = true // Aktifkan mode publik segera sebelum listener messages.upsert dipasang
        Furina.decodeJid = (jid) => {
            if (!jid) return jid
            if (/:\d+@/gi.test(jid)) {
                let decode = jidDecode(jid) || {}
                return (decode.user && decode.server && decode.user + '@' + decode.server) || jid
            }
            return jid
        }

        const clearPairingFallbackTimer = () => {
            if (pairingFallbackTimer) {
                clearTimeout(pairingFallbackTimer)
                pairingFallbackTimer = null
            }
        }

        // 1. Daftarkan creds.update PERTAMA KALI sebelum pairing/event lain agar session & pairing creds selalu tersimpan
        Furina.ev.on('creds.update', async () => {
            if (currentGen !== socketGeneration) return
            try {
                await saveCreds()
            } catch (err) {
                console.error(color(`[AUTH] Gagal menyimpan credentials: ${err?.message || err}`, 'red'))
            }
        })

        store.bind(Furina.ev)

        richfix.install(Furina)
        const _sendMessage = Furina.sendMessage.bind(Furina)
        Furina.sendMessage = async (jid, content, options = {}) => {
            const targetType = getChatTypeLabel(jid)
            if (!isValidRecipientJid(jid)) {
                const err = new Boom(`JID penerima tidak valid: ${String(jid)}`, { statusCode: 400 })
                console.error(color(`[MSG:SEND_FAIL] Target tidak valid (type=${targetType}): ${err.message}`, 'red'))
                throw err
            }
            if (!content || typeof content !== 'object') {
                const err = new Boom('Payload pesan harus berupa objek yang valid', { statusCode: 400 })
                console.error(color(`[MSG:SEND_FAIL] Payload tidak valid (type=${targetType}): ${err.message}`, 'red'))
                throw err
            }
            if (!isSocketOpen(Furina)) {
                const err = new Boom('Socket tertutup saat mencoba mengirim pesan', { statusCode: DisconnectReason.connectionClosed })
                console.error(color(`[MSG:SEND_FAIL] Socket tertutup (type=${targetType}, gen=${currentGen}): ${err.message}`, 'red'))
                throw err
            }

            const cleanOpts = sanitizeSendOptions(options)
            try {
                const result = await _sendMessage(jid, content, cleanOpts)
                if (result?.key && result?.message) {
                    cacheSentMessage(result.key, result.message)
                }
                const sentId = result?.key?.id || 'unknown'
                console.log(color(`[MSG:SEND_OK] type=${targetType} id=${sentId} quoted=${Boolean(cleanOpts.quoted)}`, 'green'))
                return result
            } catch (err) {
                const status = err?.output?.statusCode || err?.statusCode || 'unknown'
                const reason = err?.message || String(err)
                console.error(color(`[MSG:SEND_FAIL] type=${targetType} status=${status} reason=${reason}`, 'red'))
                throw err
            }
        }

        // Fungsi permintaan pairing code yang terproteksi (anti-duplikat, anti-socket-tertutup, anti-crash)
        const triggerPairingCode = async (triggerSource) => {
            if (currentGen !== socketGeneration || activeSocket !== Furina) {
                console.log(color(`[PAIRING] Mengabaikan trigger "${triggerSource}" dari socket lama (gen ${currentGen} != ${socketGeneration}).`, 'yellow'))
                return null
            }
            if (!pairingCode || Furina.authState?.creds?.registered) {
                return null
            }
            if (pairingInProgress) {
                console.log(color(`[PAIRING] Permintaan pairing sudah berjalan (${triggerSource}), mencegah pemanggilan bersamaan.`, 'yellow'))
                return null
            }
            if (pairingRequestedForGen === currentGen) {
                console.log(color(`[PAIRING] Pairing code sudah diminta pada socket gen ${currentGen}, mencegah permintaan ganda.`, 'yellow'))
                return null
            }
            if (!activePairingPhone) {
                console.error(color('[PAIRING] Nomor telepon target belum disiapkan, membatalkan requestPairingCode.', 'red'))
                return null
            }
            if (!isSocketOpen(Furina)) {
                console.log(color(`[PAIRING] Socket belum/tidak terbuka saat trigger "${triggerSource}", menunda sampai koneksi siap.`, 'yellow'))
                return null
            }

            clearPairingFallbackTimer()
            pairingInProgress = true
            pairingRequestedForGen = currentGen

            try {
                // Jeda singkat agar handshake Noise selesai sepenuhnya sebelum mengirim IQ pairing
                const settleMs = _testHooks && typeof _testHooks.pairingSettleMs === 'number' ? _testHooks.pairingSettleMs : 400
                if (settleMs > 0) await delay(settleMs)

                // Validasi ulang bahwa socket masih aktif & terbuka tepat sebelum kirim node pairing
                if (currentGen !== socketGeneration || activeSocket !== Furina) {
                    console.log(color(`[PAIRING] Socket gen ${currentGen} sudah diganti/dibersihkan sebelum requestPairingCode, melewati.`, 'yellow'))
                    return null
                }
                if (!isSocketOpen(Furina)) {
                    throw new Boom('Socket tertutup sebelum requestPairingCode dikirim', {
                        statusCode: DisconnectReason.connectionClosed
                    })
                }

                console.log(color(`[PAIRING] Meminta pairing code asli dari Baileys untuk ${activePairingPhone} (tahap: ${triggerSource}, gen: ${currentGen})...`, 'cyan'))

                // WAJIB tanpa custom pairKey palsu agar Baileys menghasilkan Crockford Base32 asli yang diterima WhatsApp HP
                const rawCode = await Furina.requestPairingCode(activePairingPhone)
                if (!rawCode || typeof rawCode !== 'string' || !rawCode.trim()) {
                    throw new Error('Server WhatsApp mengembalikan pairing code kosong.')
                }

                const cleanCode = rawCode.trim().toUpperCase()
                const formattedCode = cleanCode.match(/.{1,4}/g)?.join("-") || cleanCode
                pairingFailureCount = 0
                connectionStage = 'CODE_DISPLAYED'
                console.log(color('\n╭──────────────────────────────────────────────╮', 'green'))
                console.log(color(`│  PAIRING CODE : ${formattedCode.padEnd(28)} │`, 'green'))
                console.log(color(`│  NOMOR        : ${activePairingPhone.padEnd(28)} │`, 'green'))
                console.log(color('╰──────────────────────────────────────────────╯', 'green'))
                console.log(color('[PAIRING] Masukkan kode di WhatsApp HP > Perangkat Tertaut > Tautkan dengan nomor telepon.', 'cyan'))
                console.log(color('[PAIRING] Menunggu perangkat berhasil ditautkan (belum CONNECTED)...', 'yellow'))
                return formattedCode
            } catch (err) {
                const statusCode = err?.output?.statusCode || err?.statusCode || null
                const errMsg = err?.message || String(err)
                pairingFailureCount++

                if (statusCode === 428 || /connection closed/i.test(errMsg)) {
                    console.error(color(`[PAIRING][ERROR 428] Gagal meminta pairing code pada tahap requestPairingCode: ${errMsg} (percobaan ${pairingFailureCount}/${MAX_PAIRING_RETRIES})`, 'red'))
                } else {
                    console.error(color(`[PAIRING][ERROR ${statusCode || 'UNKNOWN'}] Gagal meminta pairing code: ${errMsg} (percobaan ${pairingFailureCount}/${MAX_PAIRING_RETRIES})`, 'red'))
                }

                // Jangan pernah tampilkan kode palsu & jangan pakai ulang socket yang sudah rusak/tertutup
                if (currentGen === socketGeneration && activeSocket === Furina) {
                    cleanupActiveSocket(`pairing-failed-${statusCode || 'err'}`)
                    scheduleReconnect(`pairing_error_${statusCode || 'unknown'}`, { isPairingFlow: true })
                }
                return null
            } finally {
                pairingInProgress = false
            }
        }

        // Expose safe trigger on socket for deterministic diagnostics/testing
        Furina._triggerPairingCode = triggerPairingCode

        // 2. Daftarkan connection.update SEBELUM pairing dimulai agar event qr / open / close tidak pernah terlewat
        Furina.ev.on('connection.update', async (update) => {
            if (currentGen !== socketGeneration || activeSocket !== Furina) {
                return
            }

            const {
                connection,
                lastDisconnect,
                qr,
                isNewLogin
            } = update

            try {
                // Saat QR/pair-device diterima pada sesi belum terdaftar, Noise handshake & registrasi 100% sudah siap
                if (qr && pairingCode && !Furina.authState?.creds?.registered) {
                    triggerPairingCode('qr-ready').catch(() => {})
                }

                if (isNewLogin) {
                    connectionStage = 'DEVICE_LINKED'
                    console.log(color('[PAIRING] Perangkat berhasil ditautkan! Menyimpan session & menunggu restart koneksi dari server WhatsApp...', 'green'))
                    try { await saveCreds() } catch {}
                }

                if (connection === 'close') {
                    clearPairingFallbackTimer()
                    const errObj = lastDisconnect?.error
                    const reason = errObj ? new Boom(errObj)?.output?.statusCode : undefined
                    const errMessage = errObj?.message || 'Unknown disconnect'
                    const currentlyRegistered = Boolean(Furina.authState?.creds?.registered)

                    console.log(color(`[CONNECTION] Koneksi ditutup (gen=${currentGen}, status=${reason ?? 'unknown'}, registered=${currentlyRegistered}): ${errMessage}`, 'yellow'))
                    cleanupActiveSocket(`close-${reason ?? 'unknown'}`)

                    if (reason === DisconnectReason.loggedOut) {
                        console.error(color(`[AUTH] Sesi logged out (401). Folder session tidak dihapus otomatis — silakan hapus folder "${authDir}" secara manual lalu jalankan ulang bot.`, 'red'))
                        return
                    }
                    if (reason === DisconnectReason.badSession) {
                        console.error(color(`[AUTH] Sesi rusak (500). Folder session tidak dihapus otomatis — silakan hapus folder "${authDir}" secara manual lalu jalankan ulang bot.`, 'red'))
                        return
                    }
                    if (reason === DisconnectReason.connectionReplaced) {
                        console.error(color('[CONNECTION] Koneksi digantikan sesi lain (440). Hentikan instance bot lain sebelum menjalankan ulang.', 'red'))
                        return
                    }
                    if (reason === DisconnectReason.restartRequired) {
                        console.log(color('[CONNECTION] Server meminta restart setelah pairing/sinkronisasi (515). Menyambungkan ulang dengan sesi baru...', 'cyan'))
                        reconnectAttempts = 0
                        pairingFailureCount = 0
                        const restartDelay = _testHooks && typeof _testHooks.reconnectDelayMs === 'number' ? _testHooks.reconnectDelayMs : 1500
                        scheduleReconnect('restart_required_515', { isPairingFlow: false, immediateMs: restartDelay })
                        return
                    }

                    if (!currentlyRegistered) {
                        pairingFailureCount++
                        scheduleReconnect(`pre_auth_close_${reason ?? 'unknown'}`, { isPairingFlow: true })
                    } else if (reason === DisconnectReason.connectionClosed) {
                        console.log(color('[CONNECTION] Koneksi terputus (428 Connection Closed), menjadwalkan reconnect bersih...', 'yellow'))
                        scheduleReconnect('connection_closed_428', { isPairingFlow: false })
                    } else if (reason === DisconnectReason.connectionLost) {
                        console.log(color('[CONNECTION] Koneksi hilang dari server, menjadwalkan reconnect...', 'yellow'))
                        scheduleReconnect('connection_lost', { isPairingFlow: false })
                    } else if (reason === DisconnectReason.timedOut) {
                        console.log(color('[CONNECTION] Waktu koneksi habis, menjadwalkan reconnect...', 'yellow'))
                        scheduleReconnect('timed_out', { isPairingFlow: false })
                    } else {
                        console.log(color(`[CONNECTION] Terputus dengan status ${reason ?? 'unknown'}, menjadwalkan reconnect...`, 'yellow'))
                        scheduleReconnect(`disconnect_${reason ?? 'unknown'}`, { isPairingFlow: false })
                    }
                    return
                }

                if (connection === "connecting" || update.receivedPendingNotifications == "false") {
                    console.log(color(`\n👀Menghubungkan...`, 'yellow'))
                }

                if (connection === "open") {
                    clearPairingFallbackTimer()
                    reconnectAttempts = 0
                    pairingFailureCount = 0
                    pairingInProgress = false
                    activePairingPhone = null
                    connectionStage = 'CONNECTED'
                    try { await saveCreds() } catch {}
                    console.log(color(`[CONNECTION] STATUS: CONNECTED — WhatsApp berhasil tersambung (${Furina.user?.id || 'active'}) & session tersimpan!`, 'green'))
                    if (!hasStartedSpinner && (!_testHooks || _testHooks.disableSpinner !== true)) {
                        hasStartedSpinner = true
                        start(`🌊`)
                    }
                    if (!_testHooks || _testHooks.runPostConnect !== false) {
                        loadModule(Furina);
                        channelSecurity.onBotConnected(Furina).catch(() => {});
                    }
                }
            } catch (err) {
                console.error(color(`[CONNECTION] Error pada handler connection.update: ${err?.message || err}`, 'red'))
                if (currentGen === socketGeneration && activeSocket === Furina) {
                    cleanupActiveSocket('connection-update-exception')
                    scheduleReconnect('connection_update_exception', { isPairingFlow: !Furina.authState?.creds?.registered })
                }
            }
        })

        // Fallback terproteksi: jika pada kondisi tertentu socket sudah OPEN + handshake selesai tetapi event qr tertunda,
        // minta pairing code hanya setelah ws benar-benar terbuka dan belum pernah diminta pada generasi ini.
        if (!isRegistered && pairingCode) {
            const fallbackWaitMs = _testHooks && typeof _testHooks.pairingFallbackMs === 'number' ? _testHooks.pairingFallbackMs : 3500
            const armFallback = () => {
                if (currentGen !== socketGeneration || activeSocket !== Furina || pairingRequestedForGen === currentGen) return
                clearPairingFallbackTimer()
                pairingFallbackTimer = setTimeout(() => {
                    pairingFallbackTimer = null
                    if (currentGen === socketGeneration && activeSocket === Furina && !Furina.authState?.creds?.registered && isSocketOpen(Furina)) {
                        triggerPairingCode('ws-open-fallback').catch(() => {})
                    }
                }, fallbackWaitMs)
            }
            if (isSocketOpen(Furina)) {
                armFallback()
            } else if (Furina.ws && typeof Furina.ws.once === 'function') {
                Furina.ws.once('open', armFallback)
            }
        }

    // Anti Call
   Furina.ev.on('call', async (XeonPapa) => {
    let botNumber = await Furina.decodeJid(Furina.user.id)
    let XeonBotNum = db.settings[botNumber].anticall
    if (!XeonBotNum) return
    console.log(XeonPapa)
    for (let XeonFucks of XeonPapa) {
    if (XeonFucks.isGroup == false) {
    if (XeonFucks.status == "offer") {
    let XeonBlokMsg = await Furina.sendTextWithMentions(XeonFucks.from, `*${Furina.user.name}* can't receive ${XeonFucks.isVideo ? `video` : `voice` } call. Sorry @${XeonFucks.from.split('@')[0]} you will be blocked. If accidentally please contact the owner to be unblocked !`)
    Furina.sendContact(XeonFucks.from, global.owner, XeonBlokMsg)
    await sleep(8000)
    await Furina.updateBlockStatus(XeonFucks.from, "block")
    }
    }
    }
    })
    
Furina.ev.on('messages.upsert', async chatUpdate => {
    if (currentGen !== socketGeneration || activeSocket !== Furina) return
    const incomingList = Array.isArray(chatUpdate?.messages) ? chatUpdate.messages : []
    if (!incomingList.length) return

    for (const kay of incomingList) {
        try {
            if (!kay || !kay.key) continue
            const msgId = kay.key.id || 'unknown'
            const chatType = getChatTypeLabel(kay.key.remoteJid)

            if (!kay.message) {
                if (kay.messageStubType === 2) {
                    console.log(color(`[MSG:CIPHERTEXT] type=${chatType} id=${msgId} — menunggu retry dekripsi aman`, 'yellow'))
                }
                continue
            }

            kay.message = unwrapMessageContainer(kay.message)
            if (!kay.message || typeof kay.message !== 'object') continue

            if (kay.key.remoteJid === 'status@broadcast') {
                try {
                    if (isSocketOpen(Furina)) await Furina.readMessages([kay.key])
                } catch (e) {
                    console.warn(color(`[MSG:STATUS_READ_WARN] id=${msgId}: ${e?.message || e}`, 'yellow'))
                }
            }

            if (!Furina.public && !kay.key.fromMe && chatUpdate.type === 'notify') continue
            if (typeof msgId === 'string' && msgId.startsWith('903D') && msgId.length === 14) continue

            const m = smsg(Furina, kay, store)
            if (!m || !m.message) continue

            const detectedCmd = extractCommandName(m, prefix)
            console.log(color(`[MSG:RECV] type=${chatType} mtype=${m.mtype || 'unknown'} id=${msgId} fromMe=${Boolean(m.fromMe)} quoted=${Boolean(m.quoted)}`, 'cyan'))
            if (detectedCmd) {
                console.log(color(`[CMD:DETECTED] cmd=${prefix}${detectedCmd} type=${chatType} id=${msgId}`, 'magenta'))
                console.log(color(`[CMD:START] cmd=${prefix}${detectedCmd} id=${msgId}`, 'blue'))
            }

            const handlerFn = (_testHooks && typeof _testHooks.messageHandler === 'function')
                ? _testHooks.messageHandler
                : require('./Furina')
            const singleUpdate = { ...chatUpdate, messages: [kay] }
            await Promise.resolve(handlerFn(Furina, m, singleUpdate, store))
        } catch (err) {
            const msgId = kay?.key?.id || 'unknown'
            console.error(color(`[MSG:HANDLER_ERROR] id=${msgId} reason=${err?.message || err}`, 'red'))
        }
    }
})
    async function getMessage(key){
        return await lookupStoredMessage(key);
    }
    Furina.ev.on('messages.update', async chatUpdate => {
        if (currentGen !== socketGeneration || activeSocket !== Furina) return
        try {
            for (const { key, update } of (chatUpdate || [])) {
                if (update?.pollUpdates && !key?.fromMe) {
                    const pollCreation = await getMessage(key)
                    if (pollCreation) {
                        const pollUpdate = await getAggregateVotesInPollMessage({
                            message: pollCreation,
                            pollUpdates: update.pollUpdates,
                        })
                        var toCmd = pollUpdate.filter(v => v.voters.length !== 0)[0]?.name
                        if (toCmd == undefined) continue
                        var prefCmd = prefix + toCmd
                        if (typeof Furina.appenTextMessage === 'function') {
                            await Furina.appenTextMessage(prefCmd, chatUpdate)
                        }
                    }
                }
            }
        } catch (err) {
            console.error(color(`[MSG:UPDATE_ERROR] ${err?.message || err}`, 'red'))
        }
    })
// === Interval Cek Sewa (singleton agar tidak duplikat saat reconnect) ===
if (!sewaInterval) {
sewaInterval = setInterval(async () => {
    try {
        const sock = activeSocket
        if (!sock || !isSocketOpen(sock)) return
        const now = Date.now()
        for (let x of sewa) {
            if (!x.id) continue
            if (x.expired === "PERMANENT") continue
            let timeLeft = x.expired - now
            if (timeLeft <= 0) {
                try {
                    await sock.groupMetadata(x.id)
                    await sock.sendMessage(x.id, { 
                        text: "⏳ *Masa Sewa Habis*\n\nWaktu sewa bot di grup ini telah berakhir. Bot akan keluar otomatis.\nTerima kasih telah menggunakan layanan kami! 🙏" 
                    })
                    await sock.groupLeave(x.id)
                } catch (e) {}
            } else if (timeLeft > 3000000 && timeLeft <= 3600000) {
                 try {
                    await sock.groupMetadata(x.id) 
                    await sock.sendMessage(x.id, { 
                        text: "⚠️ *PERINGATAN MASA SEWA*\n\nMasa sewa bot di grup ini akan berakhir dalam waktu kurang dari *1 JAM*.\nSegera hubungi Owner jika ingin memperpanjang durasi." 
                    })
                } catch (e) {}
            }
        }
        await remindSewa(sock, sewa)
    } catch (e) {}
}, 600000)
if (sewaInterval.unref) sewaInterval.unref()
}
Furina.sendTextWithMentions = async (jid, text, quoted, options = {}) => Furina.sendMessage(jid, { text: text, contextInfo: { mentionedJid: [...text.matchAll(/@(\d{0,16})/g)].map(v => v[1] + '@s.whatsapp.net') }, ...options }, { quoted })

Furina.decodeJid = (jid) => {
if (!jid) return jid
if (/:\d+@/gi.test(jid)) {
let decode = jidDecode(jid) || {}
return decode.user && decode.server && decode.user + '@' + decode.server || jid
} else return jid
}

Furina.ev.on('contacts.update', update => {
for (let contact of update) {
let id = Furina.decodeJid(contact.id)
if (store && store.contacts) store.contacts[id] = { id, name: contact.notify }
}
})

Furina.ev.on('groups.update', async (update) => {
    try {
        for (let x of update) {
            if (x.id) {
                // kalau approval dimatikan (join langsung)
                if (x.joinApprovalMode === false) {
                    let idx = sewa.findIndex(s => s.id === x.id && s.status === 'pending');
                    if (idx !== -1) {
                        sewa[idx].status = 'active';
                        fs.writeFileSync('./database/sewa.json', JSON.stringify(sewa, null, 2));
                        await Furina.sendMessage(x.id, { text: 
                            `✅ Sewa telah aktif!\n\n` +
                            `🏷️ Nama : *${await getGcName(x.id)}*\n` +
                            `🆔 ID   : *${x.id}*\n` +
                            `⏳ Durasi : *${msToDate(sewa[idx].expired - Date.now())}*`
                        });
                    }
                }
            }
        }
    } catch (e) {
        console.error("groups.update error:", e);
    }
});

Furina.getName = (jid, withoutContact  = false) => {
id = Furina.decodeJid(jid)
withoutContact = Furina.withoutContact || withoutContact 
let v
if (id.endsWith("@g.us")) return new Promise(async (resolve) => {
v = store.contacts[id] || {}
if (!(v.name || v.subject)) v = Furina.groupMetadata(id) || {}
resolve(v.name || v.subject || PhoneNumber('+' + id.replace('@s.whatsapp.net', '')).getNumber('international'))
})
else v = id === '0@s.whatsapp.net' ? {
id,
name: 'WhatsApp'
} : id === Furina.decodeJid(Furina.user.id) ?
Furina.user :
(store.contacts[id] || {})
return (withoutContact ? '' : v.name) || v.subject || v.verifiedName || PhoneNumber('+' + jid.replace('@s.whatsapp.net', '')).getNumber('international')
}

Furina.parseMention = (text = '') => {
return [...text.matchAll(/@([0-9]{5,16}|0)/g)].map(v => v[1] + '@s.whatsapp.net')
}

Furina.sendContact = async (jid, kon, quoted = '', opts = {}) => {
	let list = []
	for (let i of kon) {
	    list.push({
	    	displayName: await Furina.getName(i),
	    	vcard: `BEGIN:VCARD\nVERSION:3.0\nN:${await Furina.getName(i)}\nFN:${await Furina.getName(i)}\nitem1.TEL;waid=${i}:${i}\nitem1.X-ABLabel:Click here to chat\nitem2.EMAIL;type=INTERNET:${ytname}\nitem2.X-ABLabel:YouTube\nitem3.URL:${socialm}\nitem3.X-ABLabel:GitHub\nitem4.ADR:;;${location};;;;\nitem4.X-ABLabel:Region\nEND:VCARD`
	    })
	}
	Furina.sendMessage(jid, { contacts: { displayName: `${list.length} Contact`, contacts: list }, ...opts }, { quoted })
    }

Furina.setStatus = (status) => {
Furina.query({
tag: 'iq',
attrs: {
to: '@s.whatsapp.net',
type: 'set',
xmlns: 'status',
},
content: [{
tag: 'status',
attrs: {},
content: Buffer.from(status, 'utf-8')
}]
})
return status
}

Furina.public = true // Mengatur seperti self <false> atau publik <true>

Furina.sendImage = async (jid, path, caption = '', quoted = '', options) => {
let buffer = Buffer.isBuffer(path) ? path : /^data:.*?\/.*?;base64,/i.test(path) ? Buffer.from(path.split`,`[1], 'base64') : /^https?:\/\//.test(path) ? await (await getBuffer(path)) : fs.existsSync(path) ? fs.readFileSync(path) : Buffer.alloc(0)
return await Furina.sendMessage(jid, { image: buffer, caption: caption, ...options }, { quoted })
}

Furina.sendImageAsSticker = async (jid, path, quoted, options = {}) => {
let buff = Buffer.isBuffer(path) ? path : /^data:.*?\/.*?;base64,/i.test(path) ? Buffer.from(path.split`,`[1], 'base64') : /^https?:\/\//.test(path) ? await (await getBuffer(path)) : fs.existsSync(path) ? fs.readFileSync(path) : Buffer.alloc(0)
let buffer
if (options && (options.packname || options.author)) {
buffer = await writeExifImg(buff, options)
} else {
buffer = await imageToWebp(buff)
}
await Furina.sendMessage(jid, { sticker: { url: buffer }, ...options }, { quoted })
.then( response => {
fs.unlinkSync(buffer)
return response
})
}

Furina.sendVideoAsSticker = async (jid, path, quoted, options = {}) => {
let buff = Buffer.isBuffer(path) ? path : /^data:.*?\/.*?;base64,/i.test(path) ? Buffer.from(path.split`,`[1], 'base64') : /^https?:\/\//.test(path) ? await (await getBuffer(path)) : fs.existsSync(path) ? fs.readFileSync(path) : Buffer.alloc(0)
let buffer
if (options && (options.packname || options.author)) {
buffer = await writeExifVid(buff, options)
} else {
buffer = await videoToWebp(buff)
}
await Furina.sendMessage(jid, { sticker: { url: buffer }, ...options }, { quoted })
return buffer
}

Furina.copyNForward = async (jid, message, forceForward = false, options = {}) => {
let vtype
if (options.readViewOnce) {
message.message = message.message && message.message.ephemeralMessage && message.message.ephemeralMessage.message ? message.message.ephemeralMessage.message : (message.message || undefined)
vtype = Object.keys(message.message.viewOnceMessage.message)[0]
delete(message.message && message.message.ignore ? message.message.ignore : (message.message || undefined))
delete message.message.viewOnceMessage.message[vtype].viewOnce
message.message = {
...message.message.viewOnceMessage.message
}
}
let mtype = Object.keys(message.message)[0]
let content = await generateForwardMessageContent(message, forceForward)
let ctype = Object.keys(content)[0]
let context = {}
if (mtype != "conversation") context = message.message[mtype].contextInfo
content[ctype].contextInfo = {
...context,
...content[ctype].contextInfo
}
const waMessage = await generateWAMessageFromContent(jid, content, options ? {
...content[ctype],
...options,
...(options.contextInfo ? {
contextInfo: {
...content[ctype].contextInfo,
...options.contextInfo
}
} : {})
} : {})
await Furina.relayMessage(jid, waMessage.message, { messageId:  waMessage.key.id })
return waMessage
}

Furina.downloadAndSaveMediaMessage = async (message, filename, attachExtension = true) => {
let quoted = message.msg ? message.msg : message
let mime = (message.msg || message).mimetype || ''
let messageType = message.mtype ? message.mtype.replace(/Message/gi, '') : mime.split('/')[0]
const stream = await downloadContentFromMessage(quoted, messageType)
let buffer = Buffer.from([])
for await(const chunk of stream) {
buffer = Buffer.concat([buffer, chunk])
}
let type = await FileType.fromBuffer(buffer)
trueFileName = attachExtension ? (filename + '.' + type.ext) : filename
await fs.writeFileSync(trueFileName, buffer)
return trueFileName
}

Furina.downloadMediaMessage = async (message) => {
    let msg = message.msg ? message.msg : message
    let mime = msg.mimetype || ''
    let messageType = message.mtype ? message.mtype.replace(/Message/gi, '') : mime.split('/')[0]
    if (!msg.mediaKey) {
        console.log("Media Key tidak ditemukan, melewati proses download.")
        return Buffer.from([]) 
    }

    try {
        const stream = await downloadContentFromMessage(msg, messageType)
        let buffer = Buffer.from([])
        for await(const chunk of stream) {
            buffer = Buffer.concat([buffer, chunk])
        }
        return buffer
    } catch (e) {
        console.error("Error saat download media:", e.message)
        return Buffer.from([])
    }
}

Furina.getFile = async (PATH, save) => {
let res, filename
let data = Buffer.isBuffer(PATH) ? PATH : /^data:.*?\/.*?;base64,/i.test(PATH) ? Buffer.from(PATH.split`,`[1], 'base64') : /^https?:\/\//.test(PATH) ? await (res = await getBuffer(PATH)) : fs.existsSync(PATH) ? (filename = PATH, fs.readFileSync(PATH)) : typeof PATH === 'string' ? PATH : Buffer.alloc(0)
let type = await FileType.fromBuffer(data) || {
mime: 'application/octet-stream',
ext: 'bin'}
const tempDir = path.resolve(__dirname, 'temp')
if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true })
filename = path.join(tempDir, 'file_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6) + '.' + String(type.ext || 'bin').replace(/^\./, ''))
if (data && save) await fs.promises.writeFile(filename, data)
return {
res,
filename,
size: await getSizeMedia(data),
...type,
data}}

Furina.sendMedia = async (jid, path, fileName = '', caption = '', quoted = '', options = {}) => {
let types = await Furina.getFile(path, true)
let { mime, ext, res, data, filename } = types
if ((res && res.status !== 200) || (Buffer.isBuffer(data) && data.length <= 65536)) {
try { throw { json: JSON.parse(data.toString()) } }
catch (e) { if (e.json) throw e.json }}
let type = '', mimetype = mime, pathFile = filename
if (options.asDocument) type = 'document'
if (options.asSticker || /webp/.test(mime)) {
let { writeExif } = require('./lib/exif')
let media = { mimetype: mime, data }
pathFile = await writeExif(media, { packname: options.packname ? options.packname : global.packname, author: options.author ? options.author : global.author, categories: options.categories ? options.categories : [] })
await fs.promises.unlink(filename)
type = 'sticker'
mimetype = 'image/webp'}
else if (/image/.test(mime)) type = 'image'
else if (/video/.test(mime)) type = 'video'
else if (/audio/.test(mime)) type = 'audio'
else type = 'document'
await Furina.sendMessage(jid, { [type]: { url: pathFile }, caption, mimetype, fileName, ...options }, { quoted, ...options })
return fs.promises.unlink(pathFile)}

Furina.sendText = (jid, text, quoted = '', options) => Furina.sendMessage(jid, { text: text, ...options }, { quoted })

Furina.serializeM = (m) => smsg(Furina, m, store)

Furina.before = (teks) => smsg(Furina, m, store)

Furina.sendButtonText = (jid, buttons = [], text, footer, quoted = '', options = {}) => {
let buttonMessage = {
text,
footer,
buttons,
headerType: 2,
...options
}
Furina.sendMessage(jid, buttonMessage, { quoted, ...options })
}

Furina.sendKatalog = async (jid , title = '' , desc = '', gam , options = {}) =>{
let message = await prepareWAMessageMedia({ image: gam }, { upload: Furina.waUploadToServer })
const tod = generateWAMessageFromContent(jid,
{"productMessage": {
"product": {
"productImage": message.imageMessage,
"productId": "9999",
"title": title,
"description": desc,
"currencyCode": "INR",
"priceAmount1000": "100000",
"url": `${websitex}`,
"productImageCount": 1,
"salePriceAmount1000": "0"
},
"businessOwnerJid": `${ownernumber}@s.whatsapp.net`
}
}, options)
return Furina.relayMessage(jid, tod.message, {messageId: tod.key.id})
} 

Furina.send5ButLoc = async (jid , text = '' , footer = '', img, but = [], options = {}) =>{
var template = generateWAMessageFromContent(jid, proto.Message.fromObject({
templateMessage: {
hydratedTemplate: {
"hydratedContentText": text,
"locationMessage": {
"jpegThumbnail": img },
"hydratedFooterText": footer,
"hydratedButtons": but
}
}
}), options)
Furina.relayMessage(jid, template.message, { messageId: template.key.id })
}
global.API = (name, path = '/', query = {}, apikeyqueryname) => (name in global.APIs ? global.APIs[name]: name) + path + (query || apikeyqueryname ? '?' + new URLSearchParams(Object.entries({
    ...query, ...(apikeyqueryname ? {
        [apikeyqueryname]: global.APIKeys[name in global.APIs ? global.APIs[name]: name]
    }: {})
})): '')

Furina.sendButImg = async (jid, path, teks, fke, but, quoted = null) => {
let img = Buffer.isBuffer(path) ? path : /^data:.*?\/.*?;base64,/i.test(path) ? Buffer.from(path.split`,`[1], 'base64') : /^https?:\/\//.test(path) ? await (await getBuffer(path)) : fs.existsSync(path) ? fs.readFileSync(path) : Buffer.alloc(0)
let fjejfjjjer = {
image: img, 
jpegThumbnail: img,
caption: teks,
fileLength: "1",
footer: fke,
buttons: but,
headerType: 4,
}
Furina.sendMessage(jid, fjejfjjjer, quoted ? { quoted } : {})
}

            /**
             * Send Media/File with Automatic Type Specifier
             * @param {String} jid
             * @param {String|Buffer} path
             * @param {String} filename
             * @param {String} caption
             * @param {import('@adiwajshing/baileys').proto.WebMessageInfo} quoted
             * @param {Boolean} ptt
             * @param {Object} options
             */
Furina.sendFile = async (jid, path, filename = '', caption = '', quoted, ptt = false, options = {}) => {
  let type = await Furina.getFile(path, true);
  let { res, data: file, filename: pathFile } = type;

  if (res && res.status !== 200 || file.length <= 65536) {
    try {
      throw {
        json: JSON.parse(file.toString())
      };
    } catch (e) {
      if (e.json) throw e.json;
    }
  }

  let opt = {
    filename
  };

  if (quoted) opt.quoted = quoted;
  if (!type) options.asDocument = true;

  let mtype = '',
    mimetype = type.mime,
    convert;

  if (/webp/.test(type.mime) || (/image/.test(type.mime) && options.asSticker)) mtype = 'sticker';
  else if (/image/.test(type.mime) || (/webp/.test(type.mime) && options.asImage)) mtype = 'image';
  else if (/video/.test(type.mime)) mtype = 'video';
  else if (/audio/.test(type.mime)) {
    convert = await (ptt ? toPTT : toAudio)(file, type.ext);
    file = convert.data;
    pathFile = convert.filename;
    mtype = 'audio';
    mimetype = 'audio/ogg; codecs=opus';
  } else mtype = 'document';

  if (options.asDocument) mtype = 'document';

  delete options.asSticker;
  delete options.asLocation;
  delete options.asVideo;
  delete options.asDocument;
  delete options.asImage;

  let message = { ...options, caption, ptt, [mtype]: { url: pathFile }, mimetype };
  let m;

  try {
    m = await Furina.sendMessage(jid, message, { ...opt, ...options });
  } catch (e) {
    //console.error(e)
    m = null;
  } finally {
    if (!m) m = await Furina.sendMessage(jid, { ...message, [mtype]: file }, { ...opt, ...options });
    file = null;
    return m;
  }
}
Furina.ev.on('group-participants.update', async (anu) => {
const { welcome } = require ('./lib/welcome')
const iswel = _welcome.includes(anu.id)
const isLeft = _left.includes(anu.id)
welcome(iswel, isLeft, Furina, anu)
})
const antidelete = require('./lib/antidelete')
antidelete.registerListener(Furina)
Furina.sendFileUrl = async (jid, url, caption, quoted, options = {}) => {
      let mime = '';
      let res = await axios.head(url)
      mime = res.headers['content-type']
      if (mime.split("/")[1] === "gif") {
     return Furina.sendMessage(jid, { video: await getBuffer(url), caption: caption, gifPlayback: true, ...options}, { quoted: quoted, ...options})
      }
      let type = mime.split("/")[0]+"Message"
      if(mime === "application/pdf"){
     return Furina.sendMessage(jid, { document: await getBuffer(url), mimetype: 'application/pdf', caption: caption, ...options}, { quoted: quoted, ...options })
      }
      if(mime === "image/webp"){
     return Furina.sendMessage(jid, { sticker: await getBuffer(url), ...options}, { quoted: quoted, ...options })
      }
      if(mime.split("/")[0] === "image"){
     return Furina.sendMessage(jid, { image: await getBuffer(url), caption: caption, ...options}, { quoted: quoted, ...options})
      }
      if(mime.split("/")[0] === "video"){
     return Furina.sendMessage(jid, { video: await getBuffer(url), caption: caption, mimetype: 'video/mp4', ...options}, { quoted: quoted, ...options })
      }
      if(mime.split("/")[0] === "audio"){
     return Furina.sendMessage(jid, { audio: await getBuffer(url), caption: caption, mimetype: 'audio/mpeg', ...options}, { quoted: quoted, ...options })
      }
      }
      
      /**
     * 
     * @param {*} jid 
     * @param {*} name 
     * @param [*] values 
     * @returns 
     */
    Furina.sendPoll = (jid, name = '', values = [], selectableCount = 1) => { return Furina.sendMessage(jid, { poll: { name, values, selectableCount }}) }

return Furina

    } catch (err) {
        const msg = err?.message || String(err)
        console.error(color(`[SOCKET] Error fatal saat inisialisasi DinzID (gen=${currentGen}): ${msg}`, 'red'))
        if (pairingFallbackTimer) {
            clearTimeout(pairingFallbackTimer)
            pairingFallbackTimer = null
        }
        // Jangan retry jika error berasal dari ketidakcocokan versi WhatsApp Web yang ditentukan
        if (msg.includes('[VERSION ERROR]')) {
            cleanupActiveSocket('version-incompatible')
            return null
        }
        const wasRegistered = Boolean(activeSocket?.authState?.creds?.registered)
        if (currentGen === socketGeneration) {
            cleanupActiveSocket('init-exception')
            if (!wasRegistered) pairingFailureCount++
            scheduleReconnect('init_exception', { isPairingFlow: !wasRegistered })
        }
        return null
    } finally {
        isConnecting = false
    }
}

module.exports = {
    DinzID,
    WA_WEB_VERSION,
    validateWAWebVersionCompatibility,
    normalizePhoneNumber,
    isValidRecipientJid,
    sanitizeSendOptions,
    unwrapMessageContainer,
    isSocketOpen,
    cleanupActiveSocket,
    getPairingState,
    __setTestHooks,
    __resetPairingStateForTests
}

if (process.env.FURINA_NO_AUTOSTART !== '1') {
    DinzID().catch((err) => {
        console.error(color(`[FATAL] DinzID uncaught error: ${err?.message || err}`, 'red'))
    })
}

process.on('uncaughtException', function (err) {
console.log('Caught exception: ', err)
})
