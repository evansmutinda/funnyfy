# Draft: approximate country (privacy policy and Play Data safety)

Status: DRAFT, not applied. Apply to `public/privacy.html` only after approval.
The API already stores the country (`api/_utils/user-country.ts`, `api/user/subscription.ts`).
`MD/` is not deployed.

Change `Last updated: 2026-11-07` to the publish date.

## 1. Section 2.5: add one bullet

After `<li>IP address (rate limiting, abuse prevention, security logs)</li>`, add:

```html
<li>Approximate country, from your IP address (see section 2.8)</li>
```

## 2. Section 2.8: replace the paragraph (no new section)

Replace:

```html
<p>We do not collect GPS or device location for location-based features. We do not use the App to serve third-party advertising networks. We do not require contacts, SMS, or microphone access for core generation.</p>
```

With:

```html
<p>We do not collect your exact location (GPS). We store only an approximate country, worked out from your IP address. It is not precise location.</p>
<p>We use the country for country-level reporting only. If you do not have an active subscription, we keep the first country we receive. If you have an active subscription, we update it each time you open the App. It can be wrong if you use a VPN or travel.</p>
<p>We do not use the App to show third-party ads. We do not ask for contacts, text messages, or microphone access for the core features.</p>
```

## 3. Section 3: legitimate interests bullet

Replace:

```html
<li><strong>Legitimate interests (Art. 6(1)(f)):</strong> security, fraud and abuse prevention, rate limiting, debugging, and service improvement, where those interests are not overridden by your rights.</li>
```

With:

```html
<li><strong>Legitimate interests (Art. 6(1)(f)):</strong> security, fraud and abuse prevention, rate limiting, debugging, service improvement, and country-level reporting, where those interests are not overridden by your rights.</li>
```

## 4. Section 4: add one bullet

Add to the "We use the information above to" list:

```html
<li>See which countries people use the App in (country-level only)</li>
```

## 5. Section 6: Vercel bullet

Replace:

```html
<li>Vercel — API / server hosting</li>
```

With:

```html
<li>Vercel — API / server hosting. Vercel also provides the approximate country (see section 2.8).</li>
```

## 6. Section 8: retention bullet

Add to the retention list:

```html
<li><strong>Approximate country:</strong> kept on your user record and deleted with it.</li>
```

## 7. Google Play Data safety (Play Console, manual)

| Field | Value |
|---|---|
| Data type | Location: Approximate location |
| Collected | Yes |
| Shared | No |
| Purpose | Analytics |
| Required | Yes (sent automatically when the App connects) |
| Precise location | Not collected |

## Notes

- Country comes from the network connection, not GPS or the store.
- Existing installs get a country the next time they open the App, because the App already calls `/api/user/subscription` on every launch.
- A user who cancels keeps the last country stored while subscribed.
- The in-app privacy and terms screens now open the live pages, so this edit covers the app too once the website is deployed.
