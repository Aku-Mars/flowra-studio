// Email OTP Service for Flowra Studio
// Adapted from Acaris backend-selfhosted with Flowra Studio branding
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const path = require('path');
const db = require('../db/database');
const { loadEnvSafely } = require('./crypto-util');

loadEnvSafely('/etc/flowra/runtime.env');
loadEnvSafely(path.join(__dirname, '..', '.env'));
loadEnvSafely(path.join(__dirname, '..', '..', '.env'));

function getEmailCredentials() {
  const envUser = process.env.EMAIL_USER;
  const envPass = process.env.EMAIL_PASS;
  if (envUser && envPass) {
    return {
      service: process.env.EMAIL_SERVICE || 'gmail',
      user: envUser,
      pass: envPass,
      from: process.env.EMAIL_FROM || `Flowra Studio <${envUser}>`
    };
  }

  const dbUser = db.prepare("SELECT value FROM settings WHERE key='smtp_user'").get()?.value;
  const dbPass = db.prepare("SELECT value FROM settings WHERE key='smtp_pass'").get()?.value;
  if (dbUser && dbPass) {
    const dbHost = db.prepare("SELECT value FROM settings WHERE key='smtp_host'").get()?.value;
    const dbPort = db.prepare("SELECT value FROM settings WHERE key='smtp_port'").get()?.value;
    const dbFrom = db.prepare("SELECT value FROM settings WHERE key='smtp_from'").get()?.value;
    return {
      host: dbHost || undefined,
      port: dbPort ? parseInt(dbPort, 10) : undefined,
      service: dbHost ? undefined : 'gmail',
      user: dbUser,
      pass: dbPass,
      from: dbFrom || `Flowra Studio <${dbUser}>`
    };
  }

  return null;
}

function createTransporter() {
  const creds = getEmailCredentials();
  if (!creds) return null;

  const transportOpts = {
    auth: {
      user: creds.user,
      pass: creds.pass
    },
    connectionTimeout: 8000
  };

  if (creds.host) {
    transportOpts.host = creds.host;
    transportOpts.port = creds.port || 587;
    transportOpts.secure = transportOpts.port === 465;
  } else {
    transportOpts.service = creds.service || 'gmail';
  }

  return nodemailer.createTransport(transportOpts);
}

// Flowra Studio branded HTML email template (Adaptive Light/Dark Theme)
function generateFlowraOTPTemplate(code, type = 'register') {
  const actionText = {
    register: 'complete your new account registration',
    login: 'sign in to your Flowra Studio account',
    reset_password: 'reset your account password'
  }[type] || 'complete your account verification';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>Flowra Studio Verification Code</title>
  <style>
    :root {
      color-scheme: light dark;
      supported-color-schemes: light dark;
    }
    body {
      margin: 0;
      padding: 0;
      width: 100% !important;
      -webkit-text-size-adjust: 100%;
      -ms-text-size-adjust: 100%;
    }
    @media (prefers-color-scheme: dark) {
      .email-bg {
        background-color: #090D16 !important;
      }
      .email-card {
        background-color: #0F172A !important;
        border-color: rgba(59, 130, 246, 0.28) !important;
        box-shadow: 0 20px 60px rgba(0, 0, 0, 0.7) !important;
      }
      .email-header {
        background: linear-gradient(180deg, #131D33 0%, #0F172A 100%) !important;
        border-bottom-color: rgba(255, 255, 255, 0.08) !important;
      }
      .email-brand-title {
        color: #FFFFFF !important;
      }
      .email-brand-tag {
        background-color: rgba(59, 130, 246, 0.18) !important;
        border-color: rgba(96, 165, 250, 0.4) !important;
        color: #60A5FA !important;
      }
      .email-subtag {
        color: #94A3B8 !important;
      }
      .email-title {
        color: #F8FAFC !important;
      }
      .email-desc {
        color: #94A3B8 !important;
      }
      .email-desc strong {
        color: #F8FAFC !important;
      }
      .email-otp-box {
        background-color: #090D16 !important;
        border-color: #3B82F6 !important;
        box-shadow: 0 0 35px rgba(59, 130, 246, 0.35) !important;
      }
      .email-otp-code {
        color: #38BDF8 !important;
      }
      .email-info-card {
        background-color: rgba(59, 130, 246, 0.08) !important;
        border-color: rgba(59, 130, 246, 0.22) !important;
        color: #94A3B8 !important;
      }
      .email-info-card strong {
        color: #F8FAFC !important;
      }
      .email-footer {
        background-color: rgba(9, 13, 22, 0.85) !important;
        border-top-color: rgba(255, 255, 255, 0.06) !important;
      }
      .email-footer-text {
        color: #64748B !important;
      }
    }
  </style>
</head>
<body class="email-bg" style="margin: 0; padding: 32px 0; background-color: #F1F5F9; font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0F172A; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="email-bg" style="background-color: #F1F5F9;">
    <tr>
      <td align="center" style="padding: 0 16px;">
        <table role="presentation" width="100%" class="email-card" style="max-width: 520px; margin: 0 auto; background-color: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 20px; overflow: hidden; box-shadow: 0 10px 30px rgba(15, 23, 42, 0.06);" cellspacing="0" cellpadding="0">
          
          <!-- Header Brand Lockup -->
          <tr>
            <td class="email-header" style="background-color: #FFFFFF; padding: 36px 32px 24px; text-align: center; border-bottom: 1px solid #F1F5F9;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin: 0 auto;">
                <tr>
                  <td valign="middle" style="padding-right: 14px;">
                    <a href="https://app.example.com" target="_blank" style="text-decoration: none; display: inline-block;">
                      <img src="https://app.example.com/brand/flowra-icon-1024.png" width="44" height="44" alt="Flowra Studio" style="display: block; width: 44px; height: 44px; border-radius: 12px; box-shadow: 0 4px 12px rgba(37, 99, 235, 0.2); border: 0;" />
                    </a>
                  </td>
                  <td valign="middle" align="left">
                    <div class="email-brand-title" style="font-family: 'Outfit', 'Plus Jakarta Sans', -apple-system, sans-serif; font-size: 26px; font-weight: 800; color: #0F172A; letter-spacing: -0.5px; line-height: 1;">
                      Flowra
                    </div>
                    <div style="margin-top: 4px;">
                      <span class="email-brand-tag" style="display: inline-block; background-color: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 6px; padding: 2px 7px; font-family: 'Outfit', 'Plus Jakarta Sans', sans-serif; font-size: 10px; font-weight: 800; color: #2563EB; letter-spacing: 3px; text-transform: uppercase;">
                        STUDIO
                      </span>
                    </div>
                  </td>
                </tr>
              </table>
              <p class="email-subtag" style="color: #64748B; margin: 14px 0 0; font-size: 13px; font-weight: 500;">The Autonomous Creator Engine</p>
            </td>
          </tr>

          <!-- Content Area -->
          <tr>
            <td style="padding: 38px 32px; text-align: center;">
              <h2 class="email-title" style="color: #0F172A; margin: 0 0 12px; font-size: 21px; font-weight: 800; letter-spacing: -0.3px;">Verification Code</h2>
              <p class="email-desc" style="color: #475569; font-size: 14.5px; line-height: 1.6; margin: 0 0 28px;">
                Use the 6-digit verification code below to <strong>${actionText}</strong>:
              </p>

              <!-- OTP Code Display Card -->
              <div class="email-otp-box" style="background-color: #F8FAFC; border: 2px solid #2563EB; border-radius: 16px; padding: 18px 28px; display: inline-block; box-shadow: 0 4px 16px rgba(37, 99, 235, 0.12);">
                <span class="email-otp-code" style="font-size: 36px; font-weight: 900; letter-spacing: 12px; color: #1D4ED8; font-family: 'Courier New', Courier, monospace; display: block; margin-left: 12px;">${code}</span>
              </div>

              <!-- Info Badges -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" class="email-info-card" style="margin: 26px auto 0; background-color: #EFF6FF; border: 1px solid #DBEAFE; border-radius: 10px; padding: 10px 18px;">
                <tr>
                  <td class="email-info-text" style="color: #475569; font-size: 12.5px; font-weight: 500; text-align: center; line-height: 1.5;">
                    Code expires in <strong style="color: #0F172A;">5 minutes</strong> &bull; Never share this code with anyone
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td class="email-footer" style="background-color: #F8FAFC; padding: 22px 24px; text-align: center; border-top: 1px solid #E2E8F0;">
              <p class="email-footer-text" style="color: #64748B; font-size: 12px; margin: 0; line-height: 1.6;">
                &copy; 2026 Flowra Studio. All rights reserved.<br>
                If you did not request this verification code, you can safely ignore this email.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendOTPEmail(toEmail, code, type = 'register') {
  const creds = getEmailCredentials();

  const subjects = {
    register: 'Verification Code - Flowra Studio',
    login: 'Sign-in Verification Code - Flowra Studio',
    reset_password: 'Password Reset Code - Flowra Studio'
  };
  const subject = subjects[type] || 'Verification Code - Flowra Studio';
  const html = generateFlowraOTPTemplate(code, type);

  if (!creds) {
    console.warn(`[Email-OTP] Credentials not configured. Simulation code for ${toEmail}: ${code}`);
    return {
      success: true,
      simulated: true,
      message: 'Email transporter belum dikonfigurasi di server; OTP disimulasikan.'
    };
  }

  // Cloudflare Mail Relay (Bypasses UpCloud/cloud provider blocked SMTP outbound ports 25, 465, 587)
  const relayUrl = process.env.CLOUDFLARE_MAIL_RELAY_URL || 'https://mail-relay.freyxylia.workers.dev';
  const relayKey = process.env.CLOUDFLARE_MAIL_RELAY_KEY || '060a88da40c2cb236ee1c02b1f84fe627b2b71d8d15efb67318997df559dfcb2';
  const fromEmail = process.env.EMAIL_FROM_ADDRESS || 'no-reply@example.com';

  if (relayUrl) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      const relayRes = await fetch(relayUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'MarsMailRelay/1.0',
          'x-relay-key': relayKey
        },
        body: JSON.stringify({
          user: creds.user,
          pass: creds.pass,
          from: fromEmail,
          fromName: 'Flowra Studio',
          replyTo: fromEmail,
          to: toEmail,
          subject,
          html
        }),
        signal: controller.signal
      });
      clearTimeout(timeout);
      const relayData = await relayRes.json();
      if (relayRes.ok && relayData.success) {
        console.log(`[Email-OTP] Sent OTP to ${toEmail} via Cloudflare Mail Relay`);
        return { success: true, relayed: true };
      }
      console.warn(`[Email-OTP] Relay returned error: ${relayData.error}, attempting direct Nodemailer fallback...`);
    } catch (relayErr) {
      console.warn(`[Email-OTP] Relay connection error: ${relayErr.message}, attempting direct Nodemailer fallback...`);
    }
  }

  const transporter = createTransporter();
  if (!transporter) {
    throw new Error('Transporter tidak tersedia untuk pengiriman email.');
  }

  const mailOptions = {
    from: creds.from,
    replyTo: 'noreply@app.example.com',
    to: toEmail,
    subject,
    html
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log(`[Email-OTP] Sent OTP to ${toEmail} (messageId: ${info.messageId})`);
    return { success: true, messageId: info.messageId };
  } catch (err) {
    console.error(`[Email-OTP] Failed to send email to ${toEmail}:`, err.message);
    throw new Error(`Gagal mengirim email OTP: ${err.message}`);
  }
}

const { hashOtpCode, verifyOtpHash } = require('./token-hash');

async function generateAndSaveOTP(email, type = 'register') {
  const normalizedEmail = email.trim().toLowerCase();

  // Invalidate existing unused OTPs of the same type
  db.prepare('UPDATE email_otps SET used=1 WHERE email=? AND type=? AND used=0')
    .run(normalizedEmail, type);

  const code = crypto.randomInt(100000, 1000000).toString();
  const codeHash = hashOtpCode(normalizedEmail, type, code);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + 300; // 5 minutes

  db.prepare(`
    INSERT INTO email_otps (email, code, code_hash, type, expires_at, used, failed_attempts, created_at)
    VALUES (?, ?, ?, ?, ?, 0, 0, ?)
  `).run(normalizedEmail, '******', codeHash, type, expiresAt, now);

  await sendOTPEmail(normalizedEmail, code, type);
  return { success: true, expiresAt };
}

function verifyOTP(email, code, type = 'register') {
  const normalizedEmail = email.trim().toLowerCase();
  const cleanCode = (code || '').toString().trim();
  const now = Math.floor(Date.now() / 1000);

  // Retrieve the latest active OTP for this email and type
  const record = db.prepare(`
    SELECT id, code, code_hash, expires_at, used, failed_attempts
    FROM email_otps
    WHERE email=? AND type=? AND used=0
    ORDER BY id DESC LIMIT 1
  `).get(normalizedEmail, type);

  if (!record) {
    return { success: false, error: 'Kode OTP tidak ditemukan atau telah kadaluarsa. Silakan minta kode baru.' };
  }

  if (record.expires_at < now) {
    db.prepare('UPDATE email_otps SET used=1 WHERE id=?').run(record.id);
    return { success: false, error: 'Kode OTP telah kadaluarsa. Silakan minta kode baru.' };
  }

  const currentAttempts = record.failed_attempts || 0;
  if (currentAttempts >= 5) {
    db.prepare('UPDATE email_otps SET used=1 WHERE id=?').run(record.id);
    return { success: false, error: 'Batas percobaan OTP telah habis. Kode telah dibatalkan, silakan minta kode baru.' };
  }

  let isMatch = false;
  if (record.code_hash) {
    isMatch = verifyOtpHash(record.code_hash, normalizedEmail, type, cleanCode);
  } else if (record.code && record.code !== '******') {
    isMatch = (record.code === cleanCode);
  }

  if (!isMatch) {
    const newAttempts = currentAttempts + 1;
    const remaining = 5 - newAttempts;
    if (remaining <= 0) {
      db.prepare('UPDATE email_otps SET used=1, failed_attempts=? WHERE id=?').run(newAttempts, record.id);
      return { success: false, error: 'Kode OTP salah. Batas percobaan habis. Silakan minta kode baru.' };
    }
    db.prepare('UPDATE email_otps SET failed_attempts=? WHERE id=?').run(newAttempts, record.id);
    return { success: false, error: `Kode OTP salah. Sisa percobaan: ${remaining} kali.` };
  }

  // Mark as used
  db.prepare('UPDATE email_otps SET used=1 WHERE id=?').run(record.id);

  return { success: true };
}

module.exports = {
  getEmailCredentials,
  generateFlowraOTPTemplate,
  sendOTPEmail,
  generateAndSaveOTP,
  verifyOTP
};
