// DOKU SNAP — QRIS MPM (QR dinamis dibuat lewat API, digambar sendiri oleh kiosk).
//
// Beda dengan DOKU Checkout (./doku.js): kiosk tidak perlu memuat halaman web
// DOKU, cukup menerima teks qrContent (~240 karakter). Di sinyal lokasi yang
// putus-sambung, halaman checkout itulah yang paling sering gagal dimuat.
//
// Konfigurasi lewat .env (hanya klien yang client id-nya cocok yang memakai SNAP):
//   DOKU_SNAP_CLIENT_ID     Client ID DOKU (BRN-...), sama dengan clients.doku_client_id
//   DOKU_SNAP_MERCHANT_ID   "mall id" QRIS — tag 26 subtag 02 di QRIS statis dasbor,
//                           BUKAN NMID (ID10...) dan bukan Client ID
//   DOKU_SNAP_TERMINAL_ID   mis. A01 (tercetak di QRIS statis)
//   DOKU_SNAP_POSTAL_CODE   kode pos merchant (tag 61 di QRIS statis)
//   DOKU_SNAP_PRIVATE_KEY   path kunci privat RSA; public key-nya diunggah di
//                           dasbor DOKU (Settings > API Keys > Merchant Public Key)

const crypto = require('crypto');
const fs = require('fs');
const axios = require('axios');
const logika = require('./pembayaran-logika');

const DOKU_BASE_URL = process.env.DOKU_BASE_URL || 'https://api.doku.com';
const PATH_TOKEN = '/authorization/v1/access-token/b2b';
const PATH_GENERATE = '/snap-adapter/b2b/v1.0/qr/qr-mpm-generate';
const PATH_QUERY = '/snap-adapter/b2b/v1.0/qr/qr-mpm-query';
const SERVICE_CODE_QRIS = '47';

function konfigurasi() {
  const c = {
    clientId: process.env.DOKU_SNAP_CLIENT_ID,
    merchantId: process.env.DOKU_SNAP_MERCHANT_ID,
    terminalId: process.env.DOKU_SNAP_TERMINAL_ID,
    postalCode: process.env.DOKU_SNAP_POSTAL_CODE,
    privateKeyPath: process.env.DOKU_SNAP_PRIVATE_KEY,
  };
  return Object.values(c).every(Boolean) ? c : null;
}

/** SNAP dipakai hanya untuk klien yang dikonfigurasi di .env. */
function snapAktifUntuk(dokuClientId) {
  const c = konfigurasi();
  return Boolean(c && dokuClientId && c.clientId === dokuClientId);
}

// SNAP memakai jam lokal dengan offset: YYYY-MM-DDTHH:mm:ss+07:00.
function waktuSnap(ms = Date.now()) {
  const d = new Date(ms + 7 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}+07:00`;
}

let kunciPrivat = null;
function bacaKunciPrivat(path) {
  if (!kunciPrivat) kunciPrivat = fs.readFileSync(path);
  return kunciPrivat;
}

// Token B2B berlaku 900 detik; disimpan per client id dan diperbarui semenit
// sebelum habis, supaya polling tidak meminta token baru tiap 2 detik.
const tokenCache = new Map();

async function ambilToken(c) {
  const ada = tokenCache.get(c.clientId);
  if (ada && ada.berlakuSampai > Date.now()) return ada.token;

  const ts = waktuSnap();
  const signature = crypto
    .sign('RSA-SHA256', Buffer.from(`${c.clientId}|${ts}`), bacaKunciPrivat(c.privateKeyPath))
    .toString('base64');
  const r = await axios.post(`${DOKU_BASE_URL}${PATH_TOKEN}`, { grantType: 'client_credentials' }, {
    headers: {
      'X-CLIENT-KEY': c.clientId,
      'X-TIMESTAMP': ts,
      'X-SIGNATURE': signature,
      'Content-Type': 'application/json',
    },
    timeout: 10000,
  });
  const token = r.data?.accessToken;
  if (!token) throw new Error(`Token SNAP kosong: ${JSON.stringify(r.data)}`);
  const umurDetik = Number(r.data.expiresIn) || 900;
  tokenCache.set(c.clientId, { token, berlakuSampai: Date.now() + (umurDetik - 60) * 1000 });
  return token;
}

async function kirim(c, secretKey, path, body) {
  const token = await ambilToken(c);
  const raw = JSON.stringify(body);
  const ts = waktuSnap();
  const hashBody = crypto.createHash('sha256').update(raw).digest('hex').toLowerCase();
  const signature = crypto
    .createHmac('sha512', secretKey)
    .update(`POST:${path}:${token}:${hashBody}:${ts}`)
    .digest('base64');
  try {
    return await axios.post(`${DOKU_BASE_URL}${path}`, raw, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-TIMESTAMP': ts,
        'X-SIGNATURE': signature,
        'X-PARTNER-ID': c.clientId,
        'X-EXTERNAL-ID': `${Date.now()}${crypto.randomInt(1e6)}`,
        'CHANNEL-ID': 'H2H',
      },
      timeout: 15000,
    });
  } catch (e) {
    // Token ditolak (mis. dicabut lebih awal): buang supaya panggilan berikutnya meminta baru.
    if (e.response?.status === 401) tokenCache.delete(c.clientId);
    throw e;
  }
}

/**
 * Buat QR dinamis. Nomor invoice dipakai sebagai partnerReferenceNo.
 * @returns {Promise<{ qrContent: string, berlakuSampai: string }>}
 */
async function buatQr({ secretKey, invoiceNumber, amount }) {
  const c = konfigurasi();
  const berlakuSampai = waktuSnap(Date.now() + logika.QR_SNAP_BERLAKU_MS);
  const r = await kirim(c, secretKey, PATH_GENERATE, {
    partnerReferenceNo: invoiceNumber,
    amount: { value: `${Number(amount).toFixed(2)}`, currency: 'IDR' },
    merchantId: c.merchantId,
    terminalId: c.terminalId,
    validityPeriod: berlakuSampai,
    additionalInfo: { postalCode: c.postalCode, feeType: 1 },
  });
  const qrContent = r.data?.qrContent;
  if (!qrContent) throw new Error(`qrContent kosong: ${JSON.stringify(r.data)}`);
  return { qrContent, berlakuSampai };
}

/**
 * Tanyakan status QR ke DOKU.
 * @returns {Promise<'paid'|'expired'|'failed'|'open'|'not_found'|'unknown'>}
 */
async function tanyaQr({ secretKey }, invoiceNumber) {
  const c = konfigurasi();
  if (!c) return 'unknown';
  try {
    const r = await kirim(c, secretKey, PATH_QUERY, {
      originalReferenceNo: invoiceNumber,
      originalPartnerReferenceNo: invoiceNumber,
      serviceCode: SERVICE_CODE_QRIS,
      merchantId: c.merchantId,
    });
    return logika.klasifikasiStatusSnap(r.status, r.data, invoiceNumber);
  } catch (e) {
    if (e.response) {
      const kelas = logika.klasifikasiStatusSnap(e.response.status, e.response.data, invoiceNumber);
      if (kelas === 'unknown') {
        console.error('[SNAP] DOKU menjawab', e.response.status, 'untuk', invoiceNumber, JSON.stringify(e.response.data));
      }
      return kelas;
    }
    console.error('[SNAP] DOKU tidak bisa dihubungi untuk', invoiceNumber, '-', e.message);
    return 'unknown';
  }
}

module.exports = { konfigurasi, snapAktifUntuk, buatQr, tanyaQr, waktuSnap };
