const chalk = require("chalk")
const fs = require("fs")
global.autoTyping = false //auto tying in gc (true to on, false to off)
global.autoRecord = false //auto recording (true to on, false to off)
global.autoblockmorroco = false //auto block 212 (true to on, false to off)
global.wlcm = false
global.autokickmorroco = false //auto kick 212 (true to on, false to off) 
global.antispam = false//auto kick spammer (true to on, false to off)
global.autoreactsw = false
global.botMute = false // false = ON (merespon semua), true = OFF

//===============SETTING MENU==================\\
global.channel = '120363186130999681@newsletter'
global.gc = '120363421179070899@g.us'
global.channeln = 'FallZx Infinity OFFC' 
//===============SETTING MENU==================\\
global.thumbnail = 'https://x.xcute.workers.dev/f/images/7a6f56f80dc6.jpg'
global.thumbnailvid = 'https://x.xcute.workers.dev/f/videos/a1ad3beed558.mp4' //untuk ganti thumbnail menu wajib video ya
global.version = "0.18.0"
global.welcomeBg = 'https://i.ibb.co/4YBNyvP/mountain-sunset.jpg';
global.goodbyeBg = 'https://i.ibb.co/4YBNyvP/images-76.jpg';
global.qris = 'https://x.xcute.workers.dev/f/images/0de427cc62c3.jpg';
global.videothumb = 'https://x.xcute.workers.dev/f/videos/a1ad3beed558.mp4' //buat video/gif di allmenunya ngab wkwk
global.music = 'https://c.termai.cc/a194/YMx.mp3'
global.ig = '@fallxd671'
global.tele = '@fallxd781'
global.ttowner = '@siapa_2022'
global.ownername = 'FallZx Infinity'
global.owner = ['6285813708397'] //ganti juga di database/owner.json
global.ownernomer = '6285813708397' //ganti juga di database/owner.json
global.socialm = 'GitHub: FallEzz'
global.location = 'Indonesia' 
global.telegramToken = '7815633108:AAG4rGswoE_8_z6F-uKmME2GRX9SMnhKo-k'
global.aiso = [
    'AIzaSyBhUYKWmbG8BpGsBsm2QiEBzJhufdSwq1w',
    'AIzaSyDOPNhY2hIMnYPaUNRpHDmhMR04xau18xE',
    'AIzaSyCpX7QkYD4uKMxg3AaQjffWV8M6ZixfNsk',
    'AIzaSyB38oowbo9Q5hBsvgbx0q3BLtRdF9A_l-U',
    'AIzaSyAkO0aCzjVkNNQah_twiwWenC4vc6QBhvs',
    'AIzaSyAJhP3ffhBXYY_h5-OUFjLVbWGZWDvoIOs',
    'AIzaSyAF-DA3wbbhLOZweeoNXQ8vO1ULVOVKCsE',
    'AIzaSyBeNgb-GOFYR5f2q5UY13AUpWmDcN8ziI4'
    ]
global.api = {};
global.api.reactch = [
    'e462084f2a053697dc58d24aa0d42ff14b230f2b74c6ae7fe4d4674a764d1c42',
    '03ba12b364de7152418924027d166731148c4c23cc22916588369acb3498a2e7',
    'e40bf7cbaca4e246a0273b48bdb56c4079f8fe537b7739c5b9225b0b96079544',
	'4a84210413ac6675cf51c1f975a716eae3753c479818f173836bacc0eaea4e2c',
];
//========================setting Payment=====================\\
global.nodana = '0895410057557' // KOSONG KAN JIKA TIDAK ADA
global.nogopay = '085813708397' // KOSONG KAN JIKA TIDAK ADA 
global.noovo = '085813708397'// KOSONG KAN JIKA TIDAK ADA
//==================setting Payment Name===========================\\
global.andana = '-.' // KOSONG KAN JIKA TIDAK ADA
global.angopay = '-' // KOSONG KAN JIKA TIDAK ADA
global.anovo = '-' // KOSONG KAN JIKA TIDAK ADA
//BATAS//
global.settings = {
    autoreact: true
}
// Pick random emoji react status
global.emoji = [
    "🥶",
    "🙄",
    "😳",
    "😒",
    "🥰",
    "😎",
    "🫣",
    "😍",
    "😨",
    "😁",
    "👀",
    "👿",
    "🤖",
    "😮"
]
//==================setting bot===========================\\
global.botname = "Furina | MD✨"
global.ownernumber = '6285813708397'
global.botnumber = '6285119732048'
global.ownername = 'FallZx Infinity'
global.ownerNumber = ["6285813708397@s.whatsapp.net"]
global.ownerweb = "https://fallxdstore.zone.id"
global.websitex = ""
global.wagc = "https://chat.whatsapp.com/DpuIfQNn4WZGG4O0YtDn7S"
global.saluran = "https://whatsapp.com/channel/0029VaBOlsv002TEjlntTE2D"
global.themeemoji = '🏞️'
global.wm = "Furina | MD✨"
global.botscript = 'Dah gede nyari sc 🗿🖕' //script link
global.packname = "Furina | MD✨"
global.author = "\n\nCreate by Furina MD\n Dev : ғᴀʟʟᴢx ɪɴғɪɴɪᴛʏ"
global.creator = "6285813708397@s.whatsapp.net"
//======================== CPANEL FITUR ===========================\\
global.domain = '' // Isi Domain Lu jangan kasih tanda / di akhir link
global.apikey = 'ptla_rBcXGJhiY4FHkclS6xVVcPk5gu5tGMUTfn6PWhEIsyq' // Isi Apikey Plta Lu
global.capikey = 'ptlc_dHqgrA1oZZ0n6AA4hiT2uCKGKHpKxU5xjL1bxAJPKDx' // Isi Apikey Pltc Lu
//=========================================================//
global.apiDigitalOcean = "-"
//=========================================================//
//Server create panel egg pm2
global.apikey2 = '-' // Isi Apikey Plta Lu
global.capikey2 = '-' // Isi Apikey Pltc Lu
global.domain2 = '-' // Isi Domain Lu
global.docker2 = "ghcr.io/cekilpedia/vip:sanzubycekil" //jangan di ubah

global.eggsnya2 = '15' // id eggs yang dipakai
global.location2 = '1' // id location
//===========================//
global.virtuSimApiKey = 'k6R8Zfw1xGVBdgPvODLW5hNyuS'
global.domainotp = "https://claudeotp.com/api"
global.apikeyotp = "a395f97fe99f4fad0e790d10af518b9a"
global.eggsnya = '15' // 
global.nodes = '2'
global.location3 = '1' // 
global.tekspushkon = ""
global.tekspushkonv2 = ""
global.tekspushkonv3 = ""
global.tekspushkonv4 = ""
//===========================//
global.mess = {
   wait: "*[ FurinaMD ]* Tunggu bentar ya sayang.......",
   success: "*[ FurinaMD ]* Nih sukses bng",
   on: "*[ FurinaMD ]* Sudah aktif", 
   off: "*[ FurinaMD ]* Sudah mati",
   done: "*[ FurinaMD ]* Done nih Bang",
   owner: "ᴍᴀᴀғ ᴋᴀᴋ ғɪᴛᴜʀ ɪɴɪ ʜᴀɴʏᴀ ʙɪsᴀ ᴅɪɢᴜɴᴀᴋᴀɴ sᴀᴍᴀ ᴏᴡɴᴇʀ ʙᴏᴛ",
   premium: "ᴍᴀᴀғ ᴋᴀᴍᴜ ʙᴇʟᴏᴍ ᴍᴇɴᴊᴀᴅɪ ᴜsᴇʀ ᴘʀᴇᴍɪᴜᴍ ᴜɴᴛᴜᴋ ᴍᴇɴᴊᴀᴅɪ ᴘʀᴇᴍɪᴜᴍ sɪʟᴀᴋᴀɴ ʙᴇʟɪ ᴅɪ ᴏᴡɴᴇʀ ᴅᴇɴɢᴀɴ ᴄᴀʀᴀ ᴋᴇᴛɪᴋ  .ᴏᴡɴᴇʀ",
   query: {
       text: "ᴛᴇᴋs ɴʏᴀ ᴍᴀɴᴀ ᴋᴀᴋ ?",
       link: "ʟɪɴᴋ ɴʏᴀ ᴍᴀɴᴀ ᴋᴀᴋ ?",
   },
   error: {
       fitur: "ᴍᴏʜᴏɴ ᴍᴀᴀғ ᴋᴀᴋ ғɪᴛᴜʀ ᴇʀᴏʀ sɪʟᴀʜᴋᴀɴ ᴄʜᴀᴛ ᴅᴇᴠᴇʟᴏᴘᴇʀ ʙᴏᴛ ᴀɢᴀʀ ʙɪsᴀ sᴇɢᴇʀᴀ ᴅɪᴘᴇʀʙᴀɪᴋɪ",
   },
   only: {
       group: " ʏᴀʜ ᴍᴀᴀғ ᴋᴀᴋ ғɪᴛᴜʀ ɪɴɪ ʜᴀɴʏᴀ ʙɪsᴀ ᴅɪɢᴜɴᴀᴋᴀɴ ᴅɪ ᴅᴀʟᴀᴍ ɢʀᴏᴜᴘ",
       private: "ʏᴀʜ ᴍᴀᴀғ ᴋᴀᴋ ғɪᴛᴜʀ ɪɴɪ ʜᴀɴʏᴀ ʙɪsᴀ ᴅɪɢᴜɴᴀᴋᴀɴ ᴅɪ ᴅᴀʟᴀᴍ ᴘʀɪᴠᴀᴛᴇ ᴄʜᴀᴛ",
       owner: "ᴍᴀᴀғ ᴋᴀᴋ ғɪᴛᴜʀ ɪɴɪ ʜᴀɴʏᴀ ʙɪsᴀ ᴅɪɢᴜɴᴀᴋᴀɴ sᴀᴍᴀ ᴏᴡɴᴇʀ ʙᴏᴛ",
       admin: "ᴍᴀᴀғ ᴋᴀᴋ ғɪᴛᴜʀ ɪɴɪ ʜᴀɴʏᴀ ʙɪsᴀ ᴅɪɢᴜɴᴀᴋᴀɴ sᴀᴍᴀ ᴀᴅᴍɪɴ ɢʀᴏᴜᴘ",
       badmin: "ᴍᴀᴀғ ᴋᴀᴋ ᴋᴀʏᴀ ɴʏᴀ ᴋᴀᴋᴀᴋ ᴛɪᴅᴀᴋ ʙɪsᴀ ᴍᴇɴɢɢᴜɴᴀᴋᴀɴ ғɪᴛᴜʀ ɪɴɪ ᴅɪ ᴋᴀʀᴇɴᴀᴋᴀɴ ʙᴏᴛ ʙᴜᴋᴀɴ ᴀᴅᴍɪɴ ɢʀᴏᴜᴘ",
       premium: "ᴍᴀᴀғ ᴋᴀᴍᴜ ʙᴇʟᴏᴍ ᴍᴇɴᴊᴀᴅɪ ᴜsᴇʀ ᴘʀᴇᴍɪᴜᴍ ᴜɴᴛᴜᴋ ᴍᴇɴᴊᴀᴅɪ ᴘʀᴇᴍɪᴜᴍ sɪʟᴀᴋᴀɴ ʙᴇʟɪ ᴅɪ ᴏᴡɴᴇʀ ᴅᴇɴɢᴀɴ ᴄᴀʀᴀ ᴋᴇᴛɪᴋ  .ᴏᴡɴᴇʀ",
   }
}
//========================================\\
global.decor = {
	menut: '❏═┅═━–〈',
	menub: '┊•',
	menub2: '┊',
	menuf: '┗––––––––––✦',
	hiasan: '꒦ ͝ ꒷ ͝ ꒦ ͝ ꒷ ͝ ꒦ ͝ ꒷ ͝ ꒦ ͝ ꒷ ͝ ꒦ ͝ ꒷ ͝ ꒦ ͝ ꒷ ͝ ꒦ ͝ ꒷ ͝ ꒦ ͝ ꒷',

	menut: '––––––『',
    menuh: '』––––––',
    menub: '┊☃︎ ',
    menuf: '┗━═┅═━––––––๑\n',
	menua: '',
	menus: '☃︎',

	htki: '––––––『',
	htka: '』––––––',
	haki: '┅━━━═┅═❏',
	haka: '❏═┅═━━━┅',
	lopr: 'Ⓟ',
	lolm: 'Ⓛ',
	htjava: '❃'
}

//===========================//

global.rpg = {
    emoticon(string) {
        string = string.toLowerCase()
        let emot = {
            level: '📊',
            limit: '🎫',
            health: '❤️',
            exp: '✨',
            atm: '💳',
            money: '💰',
            bank: '🏦',
            potion: '🥤',
            diamond: '💎',
            common: '📦',
            uncommon: '🛍️',
            mythic: '🎁',
            legendary: '🗃️',
            superior: '💼',
            pet: '🔖',
            trash: '🗑',
            armor: '🥼',
            sword: '⚔️',
            makanancentaur: "🥗",
            makanangriffin: "🥙",
            makanankyubi: "🍗",
            makanannaga: "🍖",
            makananpet: "🥩",
            makananphonix: "🧀",
            pickaxe: '⛏️',
            fishingrod: '🎣',
            wood: '🪵',
            rock: '🪨',
            string: '🕸️',
            horse: '🐴',
            cat: '🐱',
            dog: '🐶',
            fox: '🦊',
            robo: '🤖',
            petfood: '🍖',
            iron: '⛓️',
            gold: '🪙',
            emerald: '❇️',
            upgrader: '🧰',
            bibitanggur: '🌱',
            bibitjeruk: '🌿',
            bibitapel: '☘️',
            bibitmangga: '🍀',
            bibitpisang: '🌴',
            anggur: '🍇',
            jeruk: '🍊',
            apel: '🍎',
            mangga: '🥭',
            pisang: '🍌',
            botol: '🍾',
            kardus: '📦',
            kaleng: '🏮',
            plastik: '📜',
            gelas: '🧋',
            chip: '♋',
            umpan: '🪱',
            naga: "🐉",
            phonix: "🦅",
            kyubi: "🦊",
            griffin: "🦒",
            centaur: "🎠",
            skata: '🧩'
        }
        let results = Object.keys(emot).map(v => [v, new RegExp(v, 'gi')]).filter(v => v[1].test(string))
        if (!results.length) return ''
        else return emot[results[0][0]]
    }
}

//new
global.sessionName = 'sessions'
global.hituet = 0
//media target
const _path = require("path")
const _thumbPath = _path.resolve(__dirname, "data/image/thumb.jpg")
global.thum = fs.existsSync(_thumbPath) ? fs.readFileSync(_thumbPath) : Buffer.alloc(0) //ur thumb pic
global.log0 = global.thum //ur logo pic
global.err4r = global.thum //ur error pic
global.thumb = global.thum //ur thumb pic
global.defaultpp = 'https://cdn.pixabay.com/photo/2015/10/05/22/37/blank-profile-picture-973460_960_720.png?q=60' //default pp wa

//menu image maker
global.flaming = 'https://www6.flamingtext.com/net-fu/proxy_form.cgi?&imageoutput=true&script=sketch-name&doScale=true&scaleWidth=800&scaleHeight=500&fontsize=100&text='
global.fluming = 'https://www6.flamingtext.com/net-fu/proxy_form.cgi?&imageoutput=true&script=fluffy-logo&doScale=true&scaleWidth=800&scaleHeight=500&fontsize=100&text='
global.flarun = 'https://www6.flamingtext.com/net-fu/proxy_form.cgi?&imageoutput=true&script=runner-logo&doScale=true&scaleWidth=800&scaleHeight=500&fontsize=100&text='
global.flasmurf = 'https://www6.flamingtext.com/net-fu/proxy_form.cgi?&imageoutput=true&script=smurfs-logo&doScale=true&scaleWidth=800&scaleHeight=500&fontsize=100&text='

global.keyopenai = process.env.OPENAI_API_KEY || ''
//documents variants
global.doc1 = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
global.doc2 = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
global.doc3 = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
global.doc4 = 'application/zip'
global.doc5 = 'application/pdf'
global.doc6 = 'application/vnd.android.package-archive'
global.spotify_client_id = process.env.SPOTIFY_CLIENT_ID || ''
global.spotify_client_secret = process.env.SPOTIFY_CLIENT_SECRET || ''
global.spotify_backup_token = process.env.SPOTIFY_BACKUP_TOKEN || ''


// ===== API key fitur migrasi (jangan tulis key asli di repo publik) =====
// .lirikbrat/.lirikvid2 : isi env YONZ_API_KEY, atau ganti '' di bawah dengan key Yonz kamu.
global.yonzApiKey = process.env.YONZ_API_KEY || ''
// .venice/.veniceimg    : isi env VENICE_API_KEY, atau ganti '' di bawah dengan key Venice kamu.
global.veniceApiKey = process.env.VENICE_API_KEY || ''
// Jembatan pesan untuk source Lirik Brat (global.msg) -> pesan Furina (global.mess)
global.msg = global.msg || { wait: global.mess?.wait || '⏳', eror: '❌' }

// Load safe runtime overrides from database/runtime_config.json (replaces self-modifying settings.js writes)
try {
    const _rtPath = _path.resolve(__dirname, "database/runtime_config.json")
    if (fs.existsSync(_rtPath)) {
        const _rt = JSON.parse(fs.readFileSync(_rtPath, "utf8"))
        if (_rt.music) global.music = _rt.music
        if (_rt.thumbnail) global.thumbnail = _rt.thumbnail
        if (_rt.spotify_backup_token) global.spotify_backup_token = _rt.spotify_backup_token
    }
} catch {}

let file = require.resolve(__filename)
fs.watchFile(file, () => {
	fs.unwatchFile(file)
	console.log(chalk.redBright(`Update'${__filename}'`))
	delete require.cache[file]
	require(file)
})
