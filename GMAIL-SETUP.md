# Enabling Gmail import

The code is written, tested and deployed — it is simply dormant. It turns on
when `VITE_GOOGLE_CLIENT_ID` is set at build time, and stays completely
invisible (no button, no Google script, no widened CSP) until then.

Everything below needs your Google account, so these are steps only you can do.
I can't create projects, complete consent screens, or enter credentials.

## The honest cost, before you start

Reading email bodies needs the `gmail.readonly` scope. Google classes that as
**restricted**, which is its strictest tier:

- **App verification** — brand verification, verified ownership of
  flighttimebuddy.com, a published privacy policy and terms, and a demo video
  showing the OAuth flow and what you do with the data.
- **CASA Tier 2 security assessment** — an annual third-party audit. Cost
  varies by assessor and scales with app complexity; budget for a recurring
  four-figure expense and several weeks of back-and-forth.
- Until verification completes you are capped at **100 test users**, and they
  see an "unverified app" warning screen.

Share Target (already live) gets you the same one-tap result with none of this.
Worth being sure Gmail is worth the ongoing cost before starting.

## Steps

1. **Create a project** — <https://console.cloud.google.com/> → new project,
   e.g. `flight-time-buddy`.

2. **Enable the API** — APIs & Services → Library → *Gmail API* → Enable.

3. **OAuth consent screen** — External. Fill in app name, support email, logo,
   the privacy policy URL and the terms URL. Add `flighttimebuddy.com` under
   Authorized domains.

4. **Add the scope** — Add or Remove Scopes → filter for Gmail →
   `.../auth/gmail.readonly`. Google will flag it as restricted and ask you to
   justify it. The honest justification: *the app reads the user's most recent
   flight confirmation to pre-fill a departure timing form; the message is
   parsed in the browser and never transmitted to any server.*

5. **Create the client ID** — Credentials → Create Credentials → OAuth client
   ID → **Web application**.
   - Authorized JavaScript origins: `https://flighttimebuddy.com`
   - (add `http://localhost:5199` too if you want to test locally)
   - No client secret is used. The browser flow doesn't need one, which is why
     this works with no backend.

6. **Set the env var in Cloudflare Pages** — Settings → Environment variables →
   `VITE_GOOGLE_CLIENT_ID` = the client ID from step 5. Redeploy.

   The build widens the CSP automatically when this is present, so there is
   nothing else to change. Verified: absent → `script-src 'self'`; present →
   `script-src 'self' https://accounts.google.com`.

7. **Submit for verification** when you're ready to go past 100 users.

## What the code does

- Requests `gmail.readonly` only. Never writes, labels, deletes or sends.
- Searches `newer_than:60d` with a subject filter for flight/itinerary/booking
  confirmations, and reads **only the single most recent match** — it does not
  pull the mailbox into the page.
- Holds the access token **in memory only**, never `localStorage`, so it cannot
  outlive the tab.
- Parses with the same local parser the paste box uses. The email body never
  leaves the device, because there is no server to send it to.

## Turning it off

Remove the env var and redeploy. Button disappears, CSP narrows, no other
changes needed.
