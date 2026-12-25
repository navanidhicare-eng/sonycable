import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Rate, Gauge } from 'k6/metrics';

/**
 * CableKhata Safe API Latency & Load Test (k6)
 *
 * Tests read-only customer and operator endpoints without hitting external
 * paid/rate-limited APIs (no live Cashfree order creation, Brevo OTPs, or NXT logins).
 *
 * Quick Run (Windows PowerShell):
 *   k6 run scripts/k6-load-test.js
 *
 * With Customer + Operator Auth & Web Dashboard:
 *   $env:BASE_URL="http://localhost:9002"
 *   $env:CUSTOMER_DOC_ID="<20+ char Firestore customer doc id>"
 *   $env:OPERATOR_TOKEN="<Firebase ID token>"
 *   $env:K6_WEB_DASHBOARD="true"
 *   k6 run scripts/k6-load-test.js
 */

const BASE_URL = (__ENV.BASE_URL || 'http://localhost:9002').replace(/\/+$/, '');
const rawDocId = (__ENV.CUSTOMER_DOC_ID || '').trim();
const CUSTOMER_DOC_ID = rawDocId.startsWith('<') ? '' : rawDocId;
const CUSTOMER_ID = (__ENV.CUSTOMER_ID || '').trim();
const CUSTOMER_MOBILE = (__ENV.CUSTOMER_MOBILE || '').trim();
const OPERATOR_TOKEN = (__ENV.OPERATOR_TOKEN || '').trim();

const VUS = Number(__ENV.VUS || 15);
const DURATION = __ENV.DURATION || '30s';

// Per-API latency metrics (ms)
const bannersTrend = new Trend('api_customer_banners_ms', true);
const portalTrend = new Trend('api_customer_portal_ms', true);
const passbookTrend = new Trend('api_customer_passbook_ms', true);
const nxtConfigTrend = new Trend('api_operator_nxt_config_ms', true);
const onboardVendorTrend = new Trend('api_operator_onboard_vendor_ms', true);
const settlementsTrend = new Trend('api_operator_settlements_ms', true);
const bannersStatus = new Gauge('api_customer_banners_status');
const portalStatus = new Gauge('api_customer_portal_status');
const passbookStatus = new Gauge('api_customer_passbook_status');
const nxtConfigStatus = new Gauge('api_operator_nxt_config_status');
const onboardVendorStatus = new Gauge('api_operator_onboard_vendor_status');
const settlementsStatus = new Gauge('api_operator_settlements_status');
const apiErrorRate = new Rate('api_error_rate');

export const options = {
  stages: [
    { duration: '10s', target: Math.max(2, Math.floor(VUS / 3)) },
    { duration: DURATION, target: VUS },
    { duration: '5s', target: 0 },
  ],
  thresholds: {
    api_error_rate: ['rate<0.02'],
    api_customer_banners_ms: ['p(95)<800'],
    api_customer_portal_ms: ['p(95)<1500'],
    api_customer_passbook_ms: ['p(95)<1500'],
  },
};

export function setup() {
  // Run customer lookup at most ONCE in setup() to avoid the 6/15min IP rate limit
  if (CUSTOMER_ID && CUSTOMER_MOBILE) {
    const res = http.post(
      `${BASE_URL}/api/customer/lookup`,
      JSON.stringify({ customerId: CUSTOMER_ID, mobile: CUSTOMER_MOBILE }),
      { headers: { 'Content-Type': 'application/json' }, tags: { name: 'customer_lookup_setup' } }
    );
    if (res.status === 200) {
      try {
        const body = JSON.parse(res.body);
        const setCookie = res.headers['Set-Cookie'] || '';
        return {
          docId: body.id || CUSTOMER_DOC_ID,
          customerToken: body.token || '',
          cookieHeader: Array.isArray(setCookie) ? setCookie.join('; ') : String(setCookie),
        };
      } catch (_) {}
    }
  }
  return {
    docId: CUSTOMER_DOC_ID,
    customerToken: '',
    cookieHeader: '',
  };
}

function record(trend, statusGauge, res, label) {
  trend.add(res.timings.duration);
  statusGauge.add(res.status);
  const ok = check(res, {
    [`${label} status 200`]: (r) => r.status === 200,
  });
  apiErrorRate.add(!ok);
}

export default function (data) {
  // 1. Public customer promo banners
  const bannersRes = http.get(`${BASE_URL}/api/customer/banners`, {
    tags: { name: 'GET /api/customer/banners' },
  });
  record(bannersTrend, bannersStatus, bannersRes, 'customer/banners');

  // 2. Customer portal & passbook (if docId provided)
  if (data && data.docId) {
    const custHeaders = {};
    if (data.customerToken) {
      custHeaders['Authorization'] = `Bearer ${data.customerToken}`;
    } else if (data.cookieHeader) {
      custHeaders['Cookie'] = data.cookieHeader;
    }

    const portalRes = http.get(
      `${BASE_URL}/api/customer/portal?id=${encodeURIComponent(data.docId)}`,
      { headers: custHeaders, tags: { name: 'GET /api/customer/portal' } }
    );
    record(portalTrend, portalStatus, portalRes, 'customer/portal');

    const passbookRes = http.get(
      `${BASE_URL}/api/customer/passbook?id=${encodeURIComponent(data.docId)}`,
      { headers: custHeaders, tags: { name: 'GET /api/customer/passbook' } }
    );
    record(passbookTrend, passbookStatus, passbookRes, 'customer/passbook');
  }

  // 3. Operator dashboard startup read APIs (if OPERATOR_TOKEN provided)
  if (OPERATOR_TOKEN) {
    const opHeaders = { Authorization: `Bearer ${OPERATOR_TOKEN}` };

    const nxtRes = http.get(`${BASE_URL}/api/operator/nxt-config`, {
      headers: opHeaders,
      tags: { name: 'GET /api/operator/nxt-config' },
    });
    record(nxtConfigTrend, nxtConfigStatus, nxtRes, 'operator/nxt-config');

    const vendorRes = http.get(`${BASE_URL}/api/onboard-vendor`, {
      headers: opHeaders,
      tags: { name: 'GET /api/onboard-vendor' },
    });
    record(onboardVendorTrend, onboardVendorStatus, vendorRes, 'onboard-vendor');

    const settlementsRes = http.get(`${BASE_URL}/api/operator/settlements`, {
      headers: opHeaders,
      tags: { name: 'GET /api/operator/settlements' },
    });
    record(settlementsTrend, settlementsStatus, settlementsRes, 'operator/settlements');
  }

  sleep(1);
}

export function handleSummary(data) {
  const rows = [
    ['GET /api/customer/banners', data.metrics.api_customer_banners_ms, data.metrics.api_customer_banners_status],
    ['GET /api/customer/portal', data.metrics.api_customer_portal_ms, data.metrics.api_customer_portal_status],
    ['GET /api/customer/passbook', data.metrics.api_customer_passbook_ms, data.metrics.api_customer_passbook_status],
    ['GET /api/operator/nxt-config', data.metrics.api_operator_nxt_config_ms, data.metrics.api_operator_nxt_config_status],
    ['GET /api/onboard-vendor', data.metrics.api_operator_onboard_vendor_ms, data.metrics.api_operator_onboard_vendor_status],
    ['GET /api/operator/settlements', data.metrics.api_operator_settlements_ms, data.metrics.api_operator_settlements_status],
  ]
    .filter(([, m]) => m && m.values && typeof m.values.max === 'number' && m.values.max > 0)
    .sort((a, b) => (b[1].values['p(95)'] || 0) - (a[1].values['p(95)'] || 0));

  const lines = [
    '',
    '=== CableKhata API Performance Summary (Slowest -> Fastest by p95) ===',
    'API                                 | Status |   Min |   Avg |   p95 |   Max',
    '------------------------------------+--------+-------+-------+-------+------',
  ];

  for (const [name, m, s] of rows) {
    const v = m.values;
    const status = s?.values?.value ?? '-';
    const line = `${name.padEnd(35)} | ${String(status).padStart(6)} | ${(v.min || 0).toFixed(0).padStart(3)}ms | ${(v.avg || 0).toFixed(0).padStart(3)}ms | ${(v['p(95)'] || 0).toFixed(0).padStart(3)}ms | ${(v.max || 0).toFixed(0).padStart(3)}ms`;
    lines.push(line);
  }

  const errPct = ((data.metrics.api_error_rate?.values?.rate || 0) * 100).toFixed(2);
  lines.push('------------------------------------+--------+-------+-------+-------+------');
  lines.push(`Error Rate: ${errPct}% | Total HTTP Reqs: ${data.metrics.http_reqs?.values?.count || 0}`);
  lines.push('');

  return {
    stdout: lines.join('\n'),
  };
}
