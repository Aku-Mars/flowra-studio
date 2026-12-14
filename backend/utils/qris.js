// utils/qris.js — Helper QRIS Dinamis standar Bank Indonesia (EMVCo MPM)
const QRCode = require('qrcode');

/**
 * Menghitung CRC16-CCITT standar QRIS Bank Indonesia (EMVCo).
 * Polinomial: 0x1021, Initial Value: 0xFFFF
 */
function crc16Ccitt(data = '') {
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Mem-parse string QRIS EMVCo menjadi array objek Tag-Length-Value terurut.
 */
function parseQrisTlv(qrisString = '') {
  const clean = String(qrisString || '').trim();
  const tlvList = [];
  let i = 0;
  while (i < clean.length) {
    if (i + 4 > clean.length) break;
    const tag = clean.slice(i, i + 2);
    const lenStr = clean.slice(i + 2, i + 4);
    const len = parseInt(lenStr, 10);
    if (isNaN(len) || i + 4 + len > clean.length) break;
    const val = clean.slice(i + 4, i + 4 + len);
    tlvList.push({ tag, len, val });
    i += 4 + len;
  }
  return tlvList;
}

/**
 * Validasi apakah string merupakan format QRIS standar (EMVCo).
 */
function isValidQris(qrisString = '') {
  const str = String(qrisString || '').trim();
  return str.startsWith('000201') && str.includes('5802ID') && str.includes('6304');
}

/**
 * Mengubah QRIS Statis menjadi QRIS Dinamis (EMVCo compliant) dengan nominal pas.
 * @param {string} staticQris - String payload QRIS statis
 * @param {number} amount - Nominal dalam Rupiah (contoh: 29069)
 * @returns {string} String payload QRIS Dinamis lengkap dengan CRC16 baru
 */
function generateDynamicQrisString(staticQris = '', amount = 0) {
  const clean = String(staticQris || '').trim();
  if (!clean) return '';

  const tlvList = parseQrisTlv(clean);
  if (!tlvList.length) return '';

  const amountNum = Math.round(Number(amount) || 0);
  const amountStr = String(amountNum > 0 ? amountNum : 0);

  // Buat list tag baru tanpa tag 63 (CRC)
  const resultList = [];
  let tag54Inserted = false;

  for (const item of tlvList) {
    // Abaikan tag CRC lama (Tag 63)
    if (item.tag === '63') continue;

    // Tag 01: Ubah Point of Initiation Method ke Dynamic (12)
    if (item.tag === '01') {
      resultList.push({ tag: '01', len: 2, val: '12' });
      continue;
    }

    // Tag 54: Jika sudah ada di posisi ini, update nilainya
    if (item.tag === '54') {
      if (amountNum > 0) {
        resultList.push({ tag: '54', len: amountStr.length, val: amountStr });
        tag54Inserted = true;
      }
      continue;
    }

    // Jika belum disisipkan dan melewati posisi sebelum Tag 58 (Country Code), sisipkan Tag 54
    if (!tag54Inserted && amountNum > 0 && Number(item.tag) >= 58) {
      resultList.push({ tag: '54', len: amountStr.length, val: amountStr });
      tag54Inserted = true;
    }

    resultList.push(item);
  }

  // Jika Tag 54 belum tersisipkan, masukkan sebelum CRC
  if (!tag54Inserted && amountNum > 0) {
    resultList.push({ tag: '54', len: amountStr.length, val: amountStr });
  }

  // Rekonstruksi string TLV
  let payload = '';
  for (const item of resultList) {
    const lenFormatted = String(item.val.length).padStart(2, '0');
    payload += `${item.tag}${lenFormatted}${item.val}`;
  }

  // Tambahkan tag 6304 dan hitung CRC16 baru
  const payloadToSign = `${payload}6304`;
  const checksum = crc16Ccitt(payloadToSign);

  return `${payloadToSign}${checksum}`;
}

/**
 * Generate QR Code Data URL (Base64 PNG) dari QRIS Dinamis.
 * @param {string} staticQris - String payload QRIS statis
 * @param {number} amount - Nominal tagihan
 * @param {object} options - Opsi ukuran
 * @returns {Promise<string>} Data URL string ("data:image/png;base64,...")
 */
async function generateDynamicQrisDataUrl(staticQris = '', amount = 0, options = {}) {
  const dynamicString = generateDynamicQrisString(staticQris, amount);
  if (!dynamicString) return null;

  const qrOptions = {
    type: 'image/png',
    width: options.width || 400,
    margin: options.margin !== undefined ? options.margin : 2,
    color: {
      dark: '#000000',
      light: '#FFFFFF'
    }
  };

  return QRCode.toDataURL(dynamicString, qrOptions);
}

module.exports = {
  crc16Ccitt,
  parseQrisTlv,
  isValidQris,
  generateDynamicQrisString,
  generateDynamicQrisDataUrl
};
