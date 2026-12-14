// Secure Client IP Resolver & Cloudflare Validator
// Prevents spoofing of CF-Connecting-IP and X-Forwarded-For headers
const net = require('net');

// Cloudflare published IP ranges (https://www.cloudflare.com/ips/)
const CLOUDFLARE_IPV4_CIDRS = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22'
];

const CLOUDFLARE_IPV6_CIDRS = [
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32'
];

function ipv4ToInt(ip) {
  const parts = ip.split('.').map(p => parseInt(p, 10));
  if (parts.length !== 4 || parts.some(p => isNaN(p) || p < 0 || p > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

const parsedIpv4Ranges = CLOUDFLARE_IPV4_CIDRS.map(cidr => {
  const [base, bits] = cidr.split('/');
  const prefixLen = parseInt(bits, 10);
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  const baseInt = ipv4ToInt(base);
  return { baseInt: (baseInt & mask) >>> 0, mask };
});

function isCloudflareIpv4(ip) {
  const ipInt = ipv4ToInt(ip);
  if (ipInt === null) return false;
  for (const range of parsedIpv4Ranges) {
    if ((ipInt & range.mask) >>> 0 === range.baseInt) return true;
  }
  return false;
}

function expandIpv6(ip) {
  const clean = ip.toLowerCase();
  const doubleColonIndex = clean.indexOf('::');
  let groups = [];
  if (doubleColonIndex !== -1) {
    const left = clean.substring(0, doubleColonIndex).split(':').filter(Boolean);
    const right = clean.substring(doubleColonIndex + 2).split(':').filter(Boolean);
    const missing = 8 - (left.length + right.length);
    if (missing < 0) return null;
    groups = [...left, ...Array(missing).fill('0'), ...right];
  } else {
    groups = clean.split(':');
  }
  if (groups.length !== 8) return null;
  let hex = '';
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
    hex += g.padStart(4, '0');
  }
  return BigInt('0x' + hex);
}

const parsedIpv6Ranges = CLOUDFLARE_IPV6_CIDRS.map(cidr => {
  const [base, bits] = cidr.split('/');
  const prefixLen = BigInt(bits);
  const mask = prefixLen === 0n ? 0n : (~0n << (128n - prefixLen)) & ((1n << 128n) - 1n);
  const baseInt = expandIpv6(base);
  return { baseInt: baseInt !== null ? (baseInt & mask) : 0n, mask };
});

function isCloudflareIpv6(ip) {
  const ipInt = expandIpv6(ip);
  if (ipInt === null) return false;
  for (const range of parsedIpv6Ranges) {
    if ((ipInt & range.mask) === range.baseInt) return true;
  }
  return false;
}

function isCloudflareIp(ip) {
  if (!ip || typeof ip !== 'string') return false;
  const clean = ip.startsWith('::ffff:') ? ip.substring(7) : ip;
  const version = net.isIP(clean);
  if (version === 4) return isCloudflareIpv4(clean);
  if (version === 6) return isCloudflareIpv6(clean);
  return false;
}

/**
 * Resolves the authenticated, trusted client IP address.
 *
 * Rules:
 * 1. Express `req.ip` reflects the direct connecting IP to our reverse proxy (Apache)
 *    when `trust proxy: 1` is configured.
 * 2. If that direct connecting IP is a verified Cloudflare Edge IP, CF-Connecting-IP is trusted.
 * 3. If the direct connecting IP is NOT Cloudflare, CF-Connecting-IP is UNTRUSTED (spoofed)
 *    and discarded. The direct connecting IP is used instead.
 * 4. X-Forwarded-For client-supplied values are never trusted blindly.
 */
function getClientIp(req) {
  if (!req) return '127.0.0.1';

  // Direct connecting IP to Apache/Node
  let directIp = req.ip || req.socket?.remoteAddress || '127.0.0.1';
  if (typeof directIp === 'string' && directIp.startsWith('::ffff:')) {
    directIp = directIp.substring(7);
  }

  // Check if request reached us through Cloudflare
  if (isCloudflareIp(directIp)) {
    const cf = req.headers?.['cf-connecting-ip'];
    if (cf && typeof cf === 'string') {
      const cleanCf = cf.trim();
      if (net.isIP(cleanCf)) {
        return cleanCf;
      }
    }
  }

  // If in local test / dev mode, allow simulated or local address
  if (directIp === '127.0.0.1' || directIp === '::1' || directIp === 'localhost') {
    // If a unit test explicitly passes x-test-ip or simulation header during testing
    if (process.env.FLOWRA_TEST_MODE === '1' && req.headers?.['x-test-ip']) {
      const testIp = String(req.headers['x-test-ip']).trim();
      if (net.isIP(testIp)) return testIp;
    }
    return '127.0.0.1';
  }

  return directIp;
}

module.exports = {
  isCloudflareIp,
  getClientIp,
  CLOUDFLARE_IPV4_CIDRS,
  CLOUDFLARE_IPV6_CIDRS
};
