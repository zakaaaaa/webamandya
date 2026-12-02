const express = require('express');
const router = express.Router();
const { supabase, validateDevice } = require('../middleware/validateDevice');
const { resolveSettings } = require('../utils/settings');
const { kirimHasilSesi } = require('../utils/deliver');
const { sendMessage, esc } = require('../utils/telegram');

// Kios mencoba ulang tiap menit; kabar gagal untuk sesi yang sama cukup
// sekali per jam supaya Telegram tidak banjir.
const kabarGagalTerakhir = new Map();
const JEDA_KABAR_GAGAL_MS = 60 * 60 * 1000;

function kabariSoftfile({ ok, sesi, tujuan, alasan, halaman }) {
  if (!ok) {
    const terakhir = kabarGagalTerakhir.get(sesi) || 0;
    if (Date.now() - terakhir < JEDA_KABAR_GAGAL_MS) return;
    kabarGagalTerakhir.set(sesi, Date.now());
  } else {
    kabarGagalTerakhir.delete(sesi);
  }
  const baris = ok
    ? ['🟢 <b>Soft file sesi offline terkirim</b>', '',
       `<b>Kode sesi:</b> <code>${esc(sesi)}</code>`,
       `<b>Dikirim ke:</b> ${esc(tujuan)}`,
       `<b>Halaman:</b> ${esc(halaman)}`]
    : ['🔴 <b>Soft file sesi offline GAGAL dikirim</b>', '',
       `<b>Kode sesi:</b> <code>${esc(sesi)}</code>`,
       `<b>Tujuan:</b> ${esc(tujuan)}`,
       `<b>Alasan:</b> ${esc(alasan)}`, '',
       '<i>Kios akan mencoba lagi otomatis tiap menit.</i>'];
  sendMessage(baris.join('\n')).catch(() => {});
}

const SMTP_HOST = process.env.SMTP_HOST;
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '587', 10);
const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;
const SMTP_FROM = process.env.SMTP_FROM || SMTP_USER;

const smtpConfigured = Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS);

let transporter = null;
function getTransporter() {
  if (!smtpConfigured) return null;
  if (!transporter) {
    const nodemailer = require('nodemailer');
    transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_PORT === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
    });
  }
  return transporter;
}

function renderTemplate(text, vars) {
  return String(text ?? '').replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? '');
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// POST /api/photobooth/email/send-result
router.post('/send-result', validateDevice, async (req, res) => {
  const { recipient_email, result_url } = req.body;
  const { id: device_id, client_id } = req.device;

  if (!recipient_email || !EMAIL_RE.test(recipient_email)) {
    return res.status(400).json({ success: false, message: 'Alamat email tidak valid.' });
  }
  if (!result_url) {
    return res.status(400).json({ success: false, message: 'result_url wajib diisi.' });
  }

  const settings = await resolveSettings(client_id, device_id);
  if (!settings.email_delivery_enabled) {
    return res.status(400).json({ success: false, message: 'Pengiriman email tidak diaktifkan untuk unit ini.' });
  }

  const logDelivery = (status) =>
    supabase.from('email_deliveries').insert({
      client_id,
      device_id,
      recipient_email,
      result_url,
      status,
    });

  if (!smtpConfigured) {
    await logDelivery('failed');
    console.error('[Email] SMTP belum dikonfigurasi (SMTP_HOST/SMTP_USER/SMTP_PASS kosong).');
    return res.status(503).json({ success: false, message: 'Layanan email belum dikonfigurasi di server.' });
  }

  const vars = { url: result_url, link: result_url, email: recipient_email };
  const subject = renderTemplate(settings.email_subject_template, vars) || 'Hasil photobooth Anda';
  const bodyText = renderTemplate(settings.email_body_template, vars) || 'Berikut hasil photobooth Anda.';

  try {
    await getTransporter().sendMail({
      from: `"${settings.email_sender_name || 'Pabrik Kenangan'}" <${SMTP_FROM}>`,
      to: recipient_email,
      subject,
      text: `${bodyText}\n\n${result_url}`,
      html: `<p>${bodyText}</p><p><a href="${result_url}">Unduh hasil foto Anda</a></p>`,
    });

    await logDelivery('sent');
    return res.json({ success: true, message: 'Email terkirim.' });
  } catch (e) {
    console.error('[Email] Gagal kirim:', e.message);
    await logDelivery('failed');
    return res.status(500).json({ success: false, message: 'Gagal mengirim email.' });
  }
});

// POST /api/photobooth/email/offline-softfile
//
// Kios yang berjalan tanpa server (build OFFLINE=true) menyimpan email
// pelanggan beserta soft file-nya di laptop. Begitu sinyal kembali, kios
// mensinkronkan transaksinya (/session/offline-sync), mengunggah strip/GIF/
// video lewat /upload/*, lalu memanggil ini supaya pelanggan menerima email
// berisi tautan halaman unduh — sama seperti email pengaduan.
//
// Tidak bergantung pada email_delivery_enabled: pelanggan sendiri yang
// meminta lewat panel email di kios. Idempoten per (sesi, alamat), karena
// jawaban yang hilang di jalan membuat kios mengirim ulang.
//
// body: hwid, session_uuid, recipient_email
router.post('/offline-softfile', validateDevice, async (req, res) => {
  const { session_uuid, recipient_email } = req.body;
  const { id: device_id } = req.device;

  if (!session_uuid || typeof session_uuid !== 'string') {
    return res.status(400).json({ success: false, message: 'session_uuid wajib diisi.' });
  }
  const tujuan = String(recipient_email || '').trim();
  if (!EMAIL_RE.test(tujuan)) {
    return res.status(400).json({ success: false, message: 'Alamat email tidak valid.' });
  }

  try {
    const { data: session, error } = await supabase
      .from('sessions')
      .select('*')
      .eq('transaction_code', session_uuid)
      .maybeSingle();
    if (error) throw new Error(error.message);
    // 404/409 = belum waktunya (transaksi atau strip belum sampai) — kios
    // mencoba lagi nanti.
    if (!session) return res.status(404).json({ success: false, message: 'Sesi belum ada di server.' });
    if (session.device_id !== device_id) {
      return res.status(403).json({ success: false, message: 'Sesi milik perangkat lain.' });
    }
    if (!session.result_url) {
      return res.status(409).json({ success: false, message: 'Photo strip belum terunggah.' });
    }

    const { data: sudah } = await supabase
      .from('email_deliveries')
      .select('id')
      .eq('recipient_email', tujuan)
      .eq('result_url', session.result_url)
      .eq('status', 'sent')
      .limit(1);
    if (sudah && sudah.length) {
      return res.json({ success: true, sudah_terkirim: true });
    }

    const hasil = await kirimHasilSesi({ session, tujuan, kodeSesi: session_uuid, alasan: 'booth' });
    const frontend = (process.env.FRONTEND_URL || 'https://www.pabrikenangan.my.id').replace(/\/$/, '');
    kabariSoftfile({
      ok: hasil.ok, sesi: session_uuid, tujuan, alasan: hasil.alasan,
      halaman: `${frontend}/download/${encodeURIComponent(session_uuid)}`,
    });
    if (!hasil.ok) {
      return res.status(502).json({ success: false, message: `Gagal mengirim email: ${hasil.alasan}` });
    }
    console.log(`[Email] Soft file offline ${session_uuid} terkirim ke ${tujuan}`);
    return res.json({ success: true, lampiran: hasil.jumlahLampiran });
  } catch (e) {
    console.error('[Email] offline-softfile gagal:', e.message);
    kabariSoftfile({ ok: false, sesi: session_uuid, tujuan, alasan: e.message });
    return res.status(500).json({ success: false, message: 'Gagal memproses email.' });
  }
});

module.exports = router;
