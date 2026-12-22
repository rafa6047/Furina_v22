'use strict';

const axios = require('axios');
const cheerio = require('cheerio');
const FormData = require('form-data');
const hdkit = require('../lib/hdkit');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

async function getToken() {
  const html = await axios.get('https://www.iloveimg.com/upscale-image', {
    headers: { 'User-Agent': UA },
    timeout: 20000
  });
  const rawHtml = String(html.data || '');
  const $ = cheerio.load(rawHtml);

  let scriptContent = '';
  $('script').each((_, el) => {
    const content = $(el).html();
    if (content && content.includes('ilovepdfConfig =')) {
      scriptContent = content;
    }
  });
  if (!scriptContent) throw new Error('ilovepdfConfig tidak ditemukan');

  const cfgMatch = /ilovepdfConfig\s*=\s*(\{[\s\S]*?\});/.exec(scriptContent);
  if (!cfgMatch) throw new Error('Token iLoveIMG tidak ditemukan');
  const json = JSON.parse(cfgMatch[1]);
  const csrf = $('meta[name="csrf-token"]').attr('content') || '';
  const taskMatch = /"taskId"\s*:\s*"([^"]+)"/.exec(rawHtml) ||
    /taskId\s*=\s*['"]([^'"]+)['"]/.exec(rawHtml) ||
    /name="task"\s+value="([^"]+)"/.exec(rawHtml);

  return { token: json.token, csrf, task: taskMatch?.[1] || json.taskId || '' };
}

async function uploadImage(server, headers, buffer, task) {
  const form = new FormData();
  form.append('name', 'image.jpg');
  form.append('chunk', '0');
  form.append('chunks', '1');
  form.append('task', task);
  form.append('preview', '1');
  form.append('file', buffer, 'image.jpg');

  const res = await axios.post(`https://${server}.iloveimg.com/v1/upload`, form, {
    headers: { ...headers, ...form.getHeaders() },
    timeout: 45000,
    maxBodyLength: Infinity
  });
  return res.data;
}

async function hdr(buffer, scale = 4) {
  try {
    const { token, csrf, task } = await getToken();
    if (!token || !task) throw new Error('Token/task dinamis iLoveIMG tidak tersedia');

    const servers = ['api1g', 'api2g', 'api3g', 'api8g', 'api9g', 'api10g', 'api11g', 'api12g', 'api15g', 'api16g'];
    const server = servers[Math.floor(Math.random() * servers.length)];
    const headers = {
      Authorization: 'Bearer ' + token,
      Origin: 'https://www.iloveimg.com',
      Referer: 'https://www.iloveimg.com/upscale-image',
      Cookie: csrf ? '_csrf=' + csrf : '',
      'User-Agent': UA
    };

    const upload = await uploadImage(server, headers, buffer, task);
    if (!upload?.server_filename) throw new Error('Upload iLoveIMG gagal');

    const form = new FormData();
    form.append('task', task);
    form.append('server_filename', upload.server_filename);
    form.append('scale', String(scale >= 4 ? 4 : 2));

    const res = await axios.post(`https://${server}.iloveimg.com/v1/upscale`, form, {
      headers: { ...headers, ...form.getHeaders() },
      responseType: 'arraybuffer',
      timeout: 60000,
      maxBodyLength: Infinity
    });
    const out = Buffer.from(res.data);
    if (hdkit.detectImageMagic(out) && out.length > 2048) return out;
    throw new Error('Respons iLoveIMG bukan gambar valid');
  } catch {
    const res = await hdkit.enhanceImage(buffer, { scale: Number(scale) || 4 });
    return res.buffer;
  }
}

module.exports = { hdr, getToken };
