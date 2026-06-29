/**
 * SAP Customer Data Cloud — Demo V2
 * Node.js / Express backend
 *
 * Changes from V1:
 *   • /subscribe page route added
 *   • /api/newsletter/send-welcome  — server-side endpoint that calls
 *     accounts.prefCenter.sendEmail after a lite account is created
 */

const express = require('express');
const path    = require('path');
const fs      = require('fs');
const axios   = require('axios');

// ─── Config ───────────────────────────────────────────────────────────────────
const configPath = path.join(__dirname, 'config.json');
if (!fs.existsSync(configPath)) { console.error('❌  config.json not found.'); process.exit(1); }
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const missing = ['apiKey', 'userKey', 'userSecret'].filter(k => !config[k] || config[k].startsWith('YOUR_'));
if (missing.length) console.warn(`⚠️   config.json missing: ${missing.join(', ')}`);

// ─── Express ──────────────────────────────────────────────────────────────────
const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

function gigyaBaseUrl(dc) { return `https://accounts.${dc || 'us1'}.gigya.com`; }
function gigyaCdnUrl(dc)  { return dc === 'us1' ? 'https://cdns.gigya.com' : `https://cdns.${dc}.gigya.com`; }

// ─── Helper: signed server-side CDC REST call ─────────────────────────────────
async function cdcServerCall(method, params = {}, timeout = 10000) {
  const url  = `${gigyaBaseUrl(config.datacenter)}/${method}`;
  const body = new URLSearchParams({
    ...params,
    apiKey:  config.apiKey,
    userKey: config.userKey,
    secret:  config.userSecret,
    format:  'json'
  });
  const r = await axios.post(url, body.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout
  });
  return r.data;
}

// ─── Route: Public config ─────────────────────────────────────────────────────
app.get('/api/config', (req, res) => {
  res.json({
    apiKey:            config.apiKey,
    datacenter:        config.datacenter || 'us1',
    sdkUrl:            `${gigyaCdnUrl(config.datacenter)}/js/gigya.js?apiKey=${config.apiKey}`,
    brand:             config.brand,
    screenSets:        config.screenSets || {},
    newsletter:          config.newsletter || {},
    consentStatements:   config.consentStatements,
    preferences:         config.preferences,
    communicationTopics: config.communicationTopics || []
  });
});

// ─── Route: CDC REST API proxy (generic — handles any depth e.g. accounts.groups.registerGroup) ──
app.post('/api/cdc/*', async (req, res) => {
  // Convert URL path segments to dot-notation: accounts/groups/registerGroup → accounts.groups.registerGroup
  const method = req.params[0].replace(/\/+/g, '.');
  console.log(`→ CDC [${method}]`, JSON.stringify(req.body));
  try {
    const data = await cdcServerCall(method, req.body);
    if (data.errorCode && data.errorCode !== 0) {
      console.warn(`  ⚠  ${data.errorCode}: ${data.errorMessage}`);
    } else {
      console.log(`  ✓  success`);
    }
    res.json(data);
  } catch (err) {
    console.error(`  ✗  ${err.message}`);
    res.status(502).json({ errorCode: 502, errorMessage: `Proxy error: ${err.message}` });
  }
});

// ─── Route: Post-subscription welcome email ───────────────────────────────────
/**
 * Called by /subscribe after the Guest Interaction screen fires onSubmit and
 * the lite account UID is available.
 *
 * Calls accounts.prefCenter.sendEmail which sends the Preferences Center link
 * email using the template configured in CDC Console → User Interfacing →
 * Email Templates → Preferences Center.
 *
 * Body: { uid: "..." }
 */
app.post('/api/newsletter/send-welcome', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ errorCode: 400, errorMessage: 'email is required' });

  console.log(`→ prefCenter.sendEmail for: ${email}`);

  try {
    const result = await cdcServerCall('accounts.prefCenter.sendEmail', { email });
    console.log('  ← prefCenter.sendEmail full response:', JSON.stringify(result));

    if (result.errorCode !== 0) {
      return res.json({ ok: false, errorCode: result.errorCode, errorMessage: result.errorMessage });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('  send-welcome error:', err.message);
    res.status(502).json({ errorCode: 502, errorMessage: err.message });
  }
});

// ─── Route: Validate invitation (unsigned — client-facing, no app credentials) ─
/**
 * invitationConfirm must be called WITHOUT userKey/secret — it's a client-side
 * API meant to be called from the invitee's browser. Using app credentials causes
 * CDC to return 403025 "Invalid token".
 */
app.post('/api/household/invitation-confirm', async (req, res) => {
  const { invitationId } = req.body;
  if (!invitationId) return res.status(400).json({ errorCode: 400, errorMessage: 'invitationId required' });

  const url  = `${gigyaBaseUrl(config.datacenter)}/accounts.groups.invitationConfirm`;
  const body = new URLSearchParams({
    invitationId,
    apiKey: config.apiKey,   // apiKey only — NO userKey or secret
    format: 'json'
  });

  try {
    const r = await axios.post(url, body.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 10000
    });
    console.log('→ invitationConfirm (unsigned):', r.data.errorCode, r.data.errorMessage || 'ok');
    res.json(r.data);
  } catch (err) {
    res.status(502).json({ errorCode: 502, errorMessage: err.message });
  }
});

// ─── Route: Finalize invitation (unsigned — client-facing, no app credentials) ─
/**
 * Two separate flows depending on whether user is already logged in:
 *
 * A) Already logged in → accounts.groups.invitation.confirm (invitationId + uid)
 * B) New/not logged in → auth.group.invite.email.login (vToken + code) gives login_token
 *                     → accounts.groups.finalizeInvitation (login_token only, no UID)
 *
 * Both must be called unsigned (apiKey only).
 */
app.post('/api/household/finalize-invitation', async (req, res) => {
  const { token, UID, login_token, invitationId } = req.body;

  let url, params;

  if (invitationId && UID) {
    // Path A: already logged in — use invitation.confirm
    url    = `${gigyaBaseUrl(config.datacenter)}/accounts.groups.invitation.confirm`;
    params = { invitationId, uid: UID, apiKey: config.apiKey, format: 'json' };
  } else if (token && login_token) {
    // Path B: came via OTP email login — use finalizeInvitation with login_token
    url    = `${gigyaBaseUrl(config.datacenter)}/accounts.groups.finalizeInvitation`;
    params = { token, login_token, apiKey: config.apiKey, format: 'json' };
  } else {
    return res.status(400).json({ errorCode: 400, errorMessage: 'Provide (invitationId + UID) or (token + login_token)' });
  }

  const body = new URLSearchParams(params);
  try {
    const r = await axios.post(url, body.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 10000
    });
    console.log('→ finalize-invitation (unsigned):', r.data.errorCode, r.data.errorMessage || 'ok');
    res.json(r.data);
  } catch (err) {
    res.status(502).json({ errorCode: 502, errorMessage: err.message });
  }
});

// ─── Route: One-time Household feature setup ─────────────────────────────────
/**
 * Sets up the household group model's schema (role field) and the site-level
 * invitationPageUrl so CDC knows where to send invitees.
 * Safe to call multiple times — setSchema is idempotent.
 */
app.post('/api/household/setup', async (req, res) => {
  const baseUrl = req.body.baseUrl || `http://localhost:${PORT}`;
  const results = {};

  // 1. Set relationship schema (member role) + group data schema (shared household info)
  results.schema = await cdcServerCall('accounts.groups.setSchema', {
    model: 'household',
    relationshipDataSchema: JSON.stringify({
      role: {
        type:            'string',
        writeAccess:     'clientModify',
        required:        false,
        fieldVisibility: 'all'
      }
    }),
    groupDataSchema: JSON.stringify({
      sharedData: {
        type:        'string',
        writeAccess: 'serverOnly',
        required:    false
      }
    })
  });

  // 2. Set landing page + email template on the model — required for invitation.send
  const inviteConfig = {
    landingPage: `${baseUrl}/household-invite`,
    expiration:  72,
    defaultLang: 'en',
    emailTemplates: {
      en: '<html xmlns="http://www.w3.org/1999/xhtml"><head><META name="from" content="Household Invite <noreply@example.com>" /><META name="subject" content="You have been invited to join a household" /></head><body style="font-family: Arial; font-size: 13px; line-height: 16px;"><div style="background: #fff; width: 600px; margin: 0 auto; padding: 30px;"><p>Hello $memberFirstName $memberLastName,</p><p>$adminFirstName $adminLastName has invited you to join their household group.</p><p>To accept the invitation, click <a href="$url">here</a>.</p><p>This link expires in 72 hours.</p></div></body></html>'
    }
  };

  // accounts.groups.updateModel requires the app key to have Groups admin permissions
  // in CDC Console → Applications → [app key] → Permissions → Groups
  results.updateModel = await cdcServerCall('accounts.groups.updateModel', {
    model:             'household',
    groupInviteConfig: JSON.stringify(inviteConfig)
  });
  console.log('updateModel result:', JSON.stringify(results.updateModel, null, 2));

  // 3. Set site config (best-effort — fails on localhost, non-fatal)
  results.siteConfig = await cdcServerCall('accounts.groups.setSiteConfig', {
    invitationPageUrl: `${baseUrl}/household-invite`,
    maxGroupsPerUser:  15
  });

  console.log('Household setup results:', JSON.stringify(results, null, 2));
  res.json(results);
});

// ─── Route: Send OTP to phone for login identifier verification ──────────────
app.post('/api/phone/send-otp', async (req, res) => {
  const { phoneNumber } = req.body;
  if (!phoneNumber) return res.status(400).json({ errorCode: 400, errorMessage: 'phoneNumber is required' });
  try {
    const result = await cdcServerCall('accounts.otp.sendCode', { phoneNumber });
    console.log('[otp] sendCode:', JSON.stringify(result, null, 2));
    res.json(result);
  } catch (err) {
    console.error('[otp] sendCode error:', err.message);
    res.status(502).json({ errorCode: 502, errorMessage: err.message });
  }
});

// ─── Route: Verify OTP code and add phone as login identifier ────────────────
app.post('/api/phone/verify-otp', async (req, res) => {
  const { vToken, code, UID } = req.body;
  if (!vToken || !code || !UID) return res.status(400).json({ errorCode: 400, errorMessage: 'vToken, code and UID are required' });
  try {
    const result = await cdcServerCall('accounts.otp.update', { vToken, code, UID });
    console.log('[otp] update:', JSON.stringify(result, null, 2));
    res.json(result);
  } catch (err) {
    console.error('[otp] update error:', err.message);
    res.status(502).json({ errorCode: 502, errorMessage: err.message });
  }
});

// ─── Route: Setup communication topic-channel combinations ───────────────────
/**
 * Registers topic-channel combinations in CDC using accounts.communications.settings.set.
 * Must be called once before setAccountInfo can accept communications data.
 * Safe to call multiple times — idempotent.
 */
app.post('/api/communications/setup', async (req, res) => {
  const results = {};
  try {
    results.newsletter_email = await cdcServerCall('accounts.communications.settings.set', {
      topicId:   'newsletter',
      channelId: 'email'
    });
    console.log('[comms] setup newsletter_email:', JSON.stringify(results.newsletter_email, null, 2));

    results.newsletter_SMS = await cdcServerCall('accounts.communications.settings.set', {
      topicId:   'newsletter',
      channelId: 'SMS'
    });
    console.log('[comms] setup newsletter_SMS:', JSON.stringify(results.newsletter_SMS, null, 2));

    res.json({ errorCode: 0, results });
  } catch (err) {
    console.error('[comms] setup error:', err.message);
    res.status(502).json({ errorCode: 502, errorMessage: err.message });
  }
});

// ─── Route: Get communication topic-channel settings ─────────────────────────
app.post('/api/communications/settings', async (req, res) => {
  try {
    const result = await cdcServerCall('accounts.communications.settings.search', {
      query: 'SELECT * FROM communicationSettings LIMIT 50'
    });
    console.log('[comms] settings.search:', JSON.stringify(result, null, 2));
    res.json(result);
  } catch (err) {
    console.error('[comms] settings error:', err.message);
    res.status(502).json({ errorCode: 502, errorMessage: err.message });
  }
});
/**
 * Server-side call to accounts.communications.getUserCommunications.
 * Requires UID + userKey/secret — cannot be called from the browser.
 * Body: { UID: "..." }
 */
app.post('/api/communications/get', async (req, res) => {
  const { UID } = req.body;
  if (!UID) return res.status(400).json({ errorCode: 400, errorMessage: 'UID is required' });
  try {
    const result = await cdcServerCall('accounts.communications.getUserCommunications', {
      UID,
      includeCommunications: 'all'
    });
    res.json(result);
  } catch (err) {
    console.error('[comms] error:', err.message);
    res.status(502).json({ errorCode: 502, errorMessage: err.message });
  }
});

// ─── Route: Save user communication topics ───────────────────────────────────
/**
 * Server-side call to accounts.communications.setUserCommunications.
 * Body: { UID: "...", communications: { newsletter_email: { status: "optIn" }, ... } }
 */
app.post('/api/communications/set', async (req, res) => {
  const { UID, communications } = req.body;
  if (!UID || !communications) return res.status(400).json({ errorCode: 400, errorMessage: 'UID and communications are required' });
  try {
    const commString = typeof communications === 'string' ? communications : JSON.stringify(communications);
    console.log('[comms] set payload - UID:', UID, 'communications:', commString);
    const result = await cdcServerCall('accounts.setAccountInfo', {
      UID,
      communications: commString
    });
    console.log('[comms] setAccountInfo (communications) result:', JSON.stringify(result, null, 2));
    res.json(result);
  } catch (err) {
    console.error('[comms] set error:', err.message);
    res.status(502).json({ errorCode: 502, errorMessage: err.message });
  }
});

// ─── Route: Audit history ─────────────────────────────────────────────────────
/**
 * Fetches consent and communication topic history from the CDC Consent Vault
 * via audit.search querying the auditLogEvent table.
 *
 * Docs: "SELECT * FROM auditLogEvent WHERE uid=... AND event='ConsentChanged'"
 * Each result has: path (consent ID), action (Granted/Withdrew), actionTimestamp, docVersion
 *
 * Body: { UID: "..." }
 */
app.post('/api/audit/history', async (req, res) => {
  const { UID } = req.body;
  if (!UID) return res.status(400).json({ errorCode: 400, errorMessage: 'UID is required' });

  try {
    // event= filter is not supported in WHERE clause — fetch all and filter client-side
    const auditResult = await cdcServerCall('audit.search', {
      query: `SELECT * FROM auditLogEvent WHERE uid="${UID}" ORDER BY actionTimestamp DESC LIMIT 500`
    }, 30000);

    const consentEvents = (auditResult.results || []).filter(ev => ev.event === 'ConsentChanged');
    const commEvents    = (auditResult.results || []).filter(ev => ev.event === 'CommunicationChanged');

    res.json({
      errorCode:     auditResult.errorCode || 0,
      errorMessage:  auditResult.errorMessage || '',
      consentEvents,
      commEvents,
      consentTotal:  consentEvents.length,
      commTotal:     commEvents.length
    });
  } catch (err) {
    console.error('[audit] search error:', err.message);
    res.status(502).json({ errorCode: 502, errorMessage: err.message });
  }
});

// ─── Page routes ──────────────────────────────────────────────────────────────
app.get('/account',            (_, res) => res.sendFile(path.join(__dirname, 'public', 'account.html')));
app.get('/consent',            (_, res) => res.sendFile(path.join(__dirname, 'public', 'consent.html')));
app.get('/preferences-center', (_, res) => res.sendFile(path.join(__dirname, 'public', 'preferences-center.html')));
app.get('/subscribe',          (_, res) => res.sendFile(path.join(__dirname, 'public', 'subscribe.html')));
app.get('/household-invite',   (_, res) => res.sendFile(path.join(__dirname, 'public', 'household-invite.html')));

// ─── Start ────────────────────────────────────────────────────────────────────
const PORT     = process.env.PORT || 443;
const HTTP_PORT = process.env.HTTP_PORT || 80;

const sslKeyPath  = path.join(__dirname, 'ssl_cert', 'test.com+4-key.pem');
const sslCertPath = path.join(__dirname, 'ssl_cert', 'test.com+4.pem');

if (fs.existsSync(sslKeyPath) && fs.existsSync(sslCertPath)) {
  const https = require('https');
  const http  = require('http');

  const sslOptions = {
    key:  fs.readFileSync(sslKeyPath),
    cert: fs.readFileSync(sslCertPath)
  };

  // HTTP → HTTPS redirect (optional — skip if port 80 is already in use)
  http.createServer((req, res) => {
    res.writeHead(301, { Location: `https://${req.headers.host}${req.url}` });
    res.end();
  }).listen(HTTP_PORT).on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`    ⚠  Port ${HTTP_PORT} in use — HTTP redirect skipped`);
    } else {
      console.error('HTTP server error:', err.message);
    }
  }).on('listening', () => {
    console.log(`    ↪  HTTP redirect on port ${HTTP_PORT}`);
  });

  https.createServer(sslOptions, app).listen(PORT, () => {
    console.log(`\n🚀  ${config.brand?.name || 'CDC Demo'}`);
    console.log(`    https://localhost:${PORT}\n`);
  });
} else {
  // Fallback to plain HTTP if certs not found
  const fallbackPort = process.env.PORT || 3000;
  app.listen(fallbackPort, () => {
    console.log(`\n🚀  ${config.brand?.name || 'CDC Demo'}`);
    console.log(`    http://localhost:${fallbackPort}`);
    console.log(`    ⚠  SSL certs not found in ssl_cert/ — running HTTP\n`);
  });
}
