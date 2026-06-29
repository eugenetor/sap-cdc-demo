# CDC Demo V2 — Deployment & CDC Console Setup Guide

## 1. Install and start

```bash
npm install
# Fill in config.json: apiKey, userKey, userSecret, datacenter
node server.js        # or: npm run dev
```

Open http://localhost:3000

---

## 2. CDC Console — Communication Topic setup

The newsletter subscription feature requires one Communication Topic with two channels.

### 2a. Create the Topic

1. Log in to **CDC Console** (console.gigya.com)
2. Navigate to **Privacy & Consent → Communication Topics**
3. Click **Create Topic**
4. Fill in:
   - **Topic ID:** `newsletter`  ← must be exactly this string (lowercase, no spaces)
   - **Display Name:** Newsletter (shown to users)
   - **Description:** Weekly updates, offers, and news
5. Click **Add Channel** and add **Email**:
   - Channel ID: `email`
   - Display name: Email
   - Enable **Double Opt-in** if your region requires it (optional)
6. Click **Add Channel** again and add **SMS**:
   - Channel ID: `sms`
   - Display name: SMS
   - Enable Double Opt-in if required (optional)
7. **Save and Publish**

This creates two `topicChannelID` values in the communications object:
- `newsletter_email`
- `newsletter_sms`

---

## 3. CDC Console — Add the topic to the subscription form

The Guest Interaction screen lives inside the **Default-Communications** screen-set.

### 3a. Open UI Builder

1. Navigate to **User Interfacing → Screen-Sets**
2. Find **Default-Communications** and click **Edit**
3. Select **Guest Interaction** screen (`gigya-guest-interaction-screen`)

### 3b. Add fields to the screen

The screen needs three fields:

**Field 1 — First Name**
- Click **Add Field** → Text Input
- Bind to: `profile.firstName`
- Label: First Name
- Mark as **Required**

**Field 2 — Identifier (email or phone)**
- This field is already present in the Guest Interaction screen by default
- In **Screen Settings**, enable **Allow multiple identifier types** so users can choose between email and phone
- The identifier type the user selects determines which channel CDC uses for the newsletter subscription

**Field 3 — Newsletter subscription checkbox**
- Click **Add Field** → Communication Topic Subscription (or Checkbox linked to topic)
- Under **Field Properties → Communication Topic**, select: `newsletter`
- This links the checkbox to both channels; CDC automatically routes to `newsletter_email` or `newsletter_sms` based on the identifier type the user provided
- Label: "Subscribe to our newsletter"
- You may pre-check this field (consult your opt-in policy)
- Mark as **Required** or optional depending on your legal requirements

### 3c. Save and Publish

1. Click **Preview** to confirm the fields appear correctly
2. Click **Save**, then **Publish**

---

## 4. CDC Console — Preferences Center email template

After a lite account is created, the app calls `accounts.prefCenter.sendEmail` to send the user a personal preferences center link. This email uses the **Preferences Center** template.

### 4a. Configure the template URL

1. Navigate to **User Interfacing → Email Templates**
2. Click **Preferences Center**
3. In the **Double Opt-In page URL** field, enter the URL of your preferences center page.
   - For local development: `http://localhost:3000/consent`
   - For production: `https://yourdomain.com/preferences`

   > **Important:** This must be a real URL that is accessible from the internet (or your test environment). CDC will embed a one-time token in the link. The Gigya Web SDK on that page automatically validates the token and creates an authenticated session for the user.

4. Click **Save**

### 4b. Customise the email content (optional)

Still on the **Preferences Center** template page, scroll down to **Email Body**. The default template includes a link to the preferences center. You can customise it to also include a registration invite:

**Suggested additions to the email body:**

```html
<p>Hello {{profile.firstName}},</p>

<p>Thank you for subscribing to the {{site.name}} newsletter!</p>

<p>
  <a href="{{preferences_center_link}}">Manage your preferences here →</a>
</p>

<hr>

<p>
  <strong>Want to get more?</strong> Create a full account to access your order
  history, member rewards, and faster checkout.
</p>

<p>
  <a href="{{site.url}}/account">Create a full account →</a>
</p>

<p style="font-size:12px;color:#999;">
  You subscribed as a guest with {{loginIDs.emails.[0]}}.
  To unsubscribe, use the Manage Preferences link above.
</p>
```

**Template variables available in CDC email templates:**
| Variable | Value |
|---|---|
| `{{profile.firstName}}` | User's first name |
| `{{profile.email}}` | User's email address |
| `{{loginIDs.emails.[0]}}` | First login email |
| `{{preferences_center_link}}` | Auto-generated preferences center URL with token |
| `{{site.name}}` | Your site name from CDC settings |
| `{{site.url}}` | Your site URL from CDC settings |

### 4c. Test the email

1. Complete a test subscription on http://localhost:3000/subscribe
2. Check the server console — you should see `→ prefCenter.sendEmail for UID: ...` followed by `← 0 ok`
3. Check the email inbox for the address you used

If you see error code `403036` it means the template URL is not configured. Set it in step 4a.

---

## 5. CDC Console — Identifier First screen-set

The login and registration flows in V2 use **Default-IdentifierFirst** instead of **Default-RegistrationLogin**.

This screen-set is created automatically for One Account sites. If you are using a Legacy site, you can still use it but must enable it:

1. Navigate to **User Interfacing → Screen-Sets**
2. Confirm **Default-IdentifierFirst** exists
3. If it doesn't, you are on a Legacy site — contact SAP support to enable One Account, or revert to using `Default-RegistrationLogin` (change `screenSets.identifierFirst` in `config.json`)

---

## 6. config.json reference

```json
{
  "apiKey":     "from CDC Console → Settings → API Key",
  "userKey":    "from CDC Console → Settings → Users → your app user",
  "userSecret": "the Secret shown next to your User Key",
  "datacenter": "us1 | eu1 | au1 | eu2 | cn1",

  "screenSets": {
    "identifierFirst": "Default-IdentifierFirst",
    "communications":  "Default-Communications"
  },

  "newsletter": {
    "topicId":      "newsletter",
    "emailChannel": "email",
    "smsChannel":   "sms"
  }
}
```

---

## 7. Flow summary

```
User visits /subscribe
  → CDC Default-Communications / gigya-guest-interaction-screen renders
  → User enters first name + (email OR phone) + checks newsletter consent
  → onAfterSubmit fires with UID
  → Server calls accounts.prefCenter.sendEmail(UID)
  → CDC sends email to user with:
      - Personal preferences center link  (manage / unsubscribe)
      - Registration invite link          (upgrade to full account)
  → Success state shown on page
```

---

## 8. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Form doesn't render | SDK not loaded | Check `apiKey` in config.json |
| `errorCode 403036` on prefCenter.sendEmail | Template URL not set | Step 4a above |
| Communication topic not appearing in form | Topic not published | Step 3c above |
| SMS channel not available | Datacenter doesn't support SMS | Check datacenter capability in CDC docs |
| `Default-IdentifierFirst` not found | Legacy site | Use `Default-RegistrationLogin` or enable One Account |
