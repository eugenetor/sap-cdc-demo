# SAP Customer Data Cloud – Demo Application

A fully-functional Node.js demo app showcasing **CIAM**, **Consent Management**, and **Preference Management** with SAP Customer Data Cloud (Gigya).

---

## What this demo includes

| Feature | Implementation |
|---|---|
| Registration / Login | Gigya Web SDK Screen-Sets |
| Social Login | Via Screen-Sets (Google, Facebook) |
| Profile management | `gigya.accounts.setAccountInfo` (Web SDK) |
| Password change & reset | Web SDK + REST proxy |
| Consent statements | `accounts.getConsentStatements` REST + `setAccountInfo` |
| Consent Vault history | `accounts.getAccountInfo(include='consents')` |
| Communication preferences | Custom `data` object via `setAccountInfo` |
| Personalization preferences | Custom `data` object via `setAccountInfo` |
| Raw account data viewer | `gigya.accounts.getAccountInfo` |
| Server-side REST proxy | Node.js/Express (secret stays on server) |
| API Explorer | Live REST call tester |
| Brand theming | Dynamic CSS variables from `config.json` |

---

## Prerequisites

- **Node.js** v18+ 
- An **SAP Customer Data Cloud** (Gigya) account with an active site
- Your **API Key** and **API Secret** from the CDC Console

---

## Step 1 — Install dependencies

```bash
cd cdc-demo
npm install
```

---

## Step 2 — Configure CDC credentials

Edit `config.json`:

```json
{
  "apiKey":    "3_xxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "apiSecret": "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "datacenter": "eu1"
}
```

### Where to find your credentials

1. Log in to the **SAP Customer Data Cloud Console** → https://console.gigya.com
2. Go to **Admin → Site Dashboard**
3. Your **API Key** is shown on the site overview page
4. Go to **Admin → Site Settings → API Keys** to find your **API Secret** (or generate a new one)

### Datacenter options

| Region | Value |
|---|---|
| US | `us1` |
| Europe | `eu1` |
| Australia | `au1` |
| China | `cn1` |
| Russia | `ru1` |

---

## Step 3 — Required CDC Console configuration

### 3a. Site Schema — Custom Data Fields

Go to **Settings → Schema Editor → Data** and add these fields to support preference management:

```json
{
  "fields": {
    "communication": {
      "type": "object",
      "fields": {
        "email": { "type": "boolean", "userModify": true, "required": false },
        "sms":   { "type": "boolean", "userModify": true, "required": false },
        "push":  { "type": "boolean", "userModify": true, "required": false }
      }
    },
    "personalization": {
      "type": "object",
      "fields": {
        "recommendations": { "type": "boolean", "userModify": true },
        "ads":             { "type": "boolean", "userModify": true }
      }
    },
    "analytics": {
      "type": "object",
      "fields": {
        "usage": { "type": "boolean", "userModify": true }
      }
    }
  }
}
```

> ⚠️ Fields must be marked `"userModify": true` or `setAccountInfo` calls will fail with a permissions error.

### 3b. Consent Statements

Go to **Privacy & Consent → Consent Statements** and create these statements:

| ID | Name | Required |
|---|---|---|
| `terms.of.service` | Terms of Service | Yes |
| `privacy.policy` | Privacy Policy | Yes |
| `marketing.email` | Marketing Communications | No |
| `third.party.sharing` | Third-Party Data Sharing | No |

For each statement:
1. Click **Add Statement**
2. Set the **ID** (dot-separated, e.g. `terms.of.service`)
3. Add a version (e.g. `1.0`) with the document text
4. Set **Mandatory** to yes/no
5. **Publish** the statement

### 3c. Site Policies

Go to **Settings → Policies** and configure:

- **Registration** → Allow email registration: ✓ Enabled
- **Email Verification** → Required before login: (your choice)
- **Password** → Minimum length: 8, complexity: medium
- **CAPTCHA** → Optional, recommended for production

### 3d. Social Login (optional)

Go to **Settings → Social Providers** to configure Google, Facebook, Apple, etc.  
Each provider requires creating an OAuth app in their respective developer consoles.

### 3e. Screen-Sets

The demo uses the default Screen-Sets (`Default-RegistrationLogin`, `Default-ProfileUpdate`).  
Customize them at **UI Builder → Screen-Sets** in the CDC Console.

To add consent checkboxes to the registration screen:
1. Open `Default-RegistrationLogin` → `gigya-register-screen`
2. Add **Consent Statement** fields for your mandatory consents
3. Save and publish

---

## Step 4 — Customize the brand

Edit the `brand` section of `config.json` to mock any customer website:

```json
"brand": {
  "name":            "My Client Brand",
  "tagline":         "Your custom tagline here",
  "primaryColor":    "#0064a4",
  "secondaryColor":  "#ff6b35",
  "accentColor":     "#004d7a",
  "textOnPrimary":   "#ffffff",
  "logoText":        "BRAND",
  "heroTitle":       "Welcome to Our Platform",
  "heroSubtitle":    "Sign up for a personalized experience.",
  "headerLinks": [
    { "label": "Products", "url": "#" },
    { "label": "Solutions", "url": "#" },
    { "label": "Support",  "url": "#" }
  ],
  "features": [
    { "icon": "⚡", "title": "Fast",    "text": "Lightning-fast performance." },
    { "icon": "🔒", "title": "Secure",  "text": "Enterprise-grade security."  },
    { "icon": "📊", "title": "Insights","text": "Real-time analytics."        }
  ]
}
```

You can also provide a `logoUrl` pointing to any image URL to display a real logo.

---

## Step 5 — Run the app

```bash
npm start
```

Open: **http://localhost:3000**

For development with auto-reload:
```bash
npm run dev
```

---

## Application pages

| URL | Description |
|---|---|
| `/` | Branded homepage with hero, features, login/register CTAs |
| `/account` | Profile management, password, email, raw data, Screen-Sets |
| `/consent` | Consent statements, preferences, history, API Explorer |
| `/api/config` | Public config (apiKey + brand, no secret) |
| `/api/cdc/:ns/:method` | Server-side REST proxy to Gigya |

---

## Architecture

```
Browser                     Node.js Server              SAP CDC (Gigya)
─────────                   ──────────────              ───────────────
                                                        
index.html          loads   gigya.js SDK    ──────────→ Gigya CDN
    │                                                   (Web SDK)
    │  Gigya JS SDK (client-side)                           │
    │  gigya.accounts.*  ────────────────────────────────→  │
    │  (login, register,                                    │
    │   showScreenSet,                                      │
    │   setAccountInfo, etc.)                               │
    │                                                        │
    │  Fetch /api/config ──→ Express GET /api/config         │
    │  (brand, apiKey)                                       │
    │                                                        │
    │  Fetch /api/cdc/*  ──→ Express POST /api/cdc/*  ────→  REST API
    │  (profile update,         adds apiKey + secret         accounts.*
    │   consent fetch,          forwards to Gigya
    │   admin reads)
```

**Key security note:** The `apiSecret` never leaves the Node.js server. The browser only receives the `apiKey` (which is public). All server-side REST calls are proxied through `/api/cdc/*`.

---

## Troubleshooting

### `errorCode: 403` — Forbidden
- Check your API Key and Secret in `config.json`
- Ensure you're using the correct datacenter (eu1, us1, etc.)
- Verify the method is enabled in your CDC site settings

### `errorCode: 400006` — Schema validation failed
- The data field you're trying to write is not in the site schema
- Check the Schema Editor and add the field with `userModify: true`

### Gigya SDK not loading
- Check browser console for script errors
- Verify the API Key is correct
- Ensure your CDC site is active (not suspended)

### Consent statements not appearing in CDC history tab
- Make sure you've created consent statements in the CDC Console under **Privacy & Consent**
- Consent statements defined only in `config.json` are local UI-only; they need to match what's configured in CDC

---

## Key CDC APIs used

| API | Type | Purpose |
|---|---|---|
| `gigya.accounts.showScreenSet()` | Web SDK | Launch login/register/profile UI |
| `gigya.accounts.addEventHandlers()` | Web SDK | Listen for login/logout events |
| `gigya.accounts.getAccountInfo()` | Web SDK | Fetch current user's full profile |
| `gigya.accounts.setAccountInfo()` | Web SDK | Update profile, consents, preferences |
| `gigya.accounts.logout()` | Web SDK | End the user's session |
| `accounts.getAccountInfo` | REST | Server-side account fetch |
| `accounts.setAccountInfo` | REST | Server-side account update |
| `accounts.resetPassword` | REST | Trigger password reset email |
| `accounts.getConsentStatements` | REST | Fetch consent statement definitions |
| `accounts.getSchema` | REST | Fetch site schema |
| `accounts.getPolicies` | REST | Fetch site policies |
