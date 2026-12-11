# FunnyFy Privacy Policy

**Effective date:** 2026-08-26
**Last updated:** 2026-12-03

> Draft. This matches `public/privacy.html`. It is not published yet.

This policy explains what information the FunnyFy app and its servers collect, why, and who gets it. By using FunnyFy you agree to this policy.

---

## 1. Who we are

FunnyFy is an AI image app run by EMK Studios. You choose a photo and a style, and the app creates a stylized image. Subscriptions are sold through Google Play and managed with RevenueCat.

## 2. What we collect

We do not ask for your name, phone number or postal address, and we do not ask you to create an account.

### 2.1 Photos you upload

- When you upload a photo, the app sends it to our servers. We send it to Replicate (image generation) and Sightengine (content checks).
- Before we store the photo, we remove its metadata, including any location (GPS) data the phone added to it.
- We store the photo with your generation request so the request can be processed, retried if it fails, and reviewed for quality and safety.
- We keep the stored photo until you ask us to delete it (see section 9).
- We do not extract, store or use facial geometry, face templates or face embeddings.

### 2.2 Generated images

- Replicate deletes the generated image automatically one hour after it is created.
- We keep a copy of each generated image in a private Google Drive folder that only authorized EMK Studios staff can access. We use it to check quality and investigate reports of misuse. It is labelled with your anonymous ID.
- We keep these copies for quality review and delete them once that review is finished. There is no fixed timeline, and we do not delete these copies on request.
- We do not use your photos or generated images to train AI models, and we do not sell them or share them with advertisers.

### 2.3 Anonymous ID

The first time you open the app, it creates a random anonymous ID. We store it on your device and on our servers. We use it to sign your requests in, apply usage limits, link your subscription and label review copies. It is not your name, and it is not built from your device's hardware identifiers.

### 2.4 Country

- We learn the country of your internet connection from your IP address. Our hosting provider, Vercel, provides this country code to us. It is not your exact location.
- If you do not have an active subscription, we store the first country we receive and keep it.
- If you have an active subscription, we update the country each time you open the app.
- We use the country for country-level reporting and planning. We do not use it for advertising and do not sell it.
- The country can be wrong, for example if you use a VPN or travel.

### 2.5 Subscription and purchase information

Your subscription status, plan, renewal and expiry dates, and a customer ID from RevenueCat or Google Play. Google Play handles payments. We never receive your full card number. We do not ask for your email address, but if Google Play or RevenueCat passes one to us with a purchase, we keep it with the purchase record.

### 2.6 Usage

How many generations you make in each billing period, so we can apply your plan limits.

### 2.7 Technical and security information

- IP address
- App and device details, such as the device model, operating system version and app version

We use this for security, rate limiting, preventing abuse and fixing problems.

### 2.8 Crash reports

If crash reporting is on, Sentry receives crash details linked to your anonymous ID. Sentry does not collect default personal information from the app.

### 2.9 Images on your device

Images you save stay on your device. The app only reads the photos you choose to upload.

### 2.10 What we do not collect

- Your exact location (GPS). The app does not ask for location permission.
- Contacts, text messages, or microphone audio. The app does not use these.
- Data for third-party advertising. The app has no advertising SDKs.

## 3. Legal bases (GDPR and UK GDPR)

- **Contract (Art. 6(1)(b)):** to generate images, run subscriptions and apply limits that you ask for.
- **Legitimate interests (Art. 6(1)(f)):** security, preventing abuse, checking the quality of generated images, and country-level reporting. We weigh these against your rights.
- **Legal obligation (Art. 6(1)(c)):** tax, accounting and legal requests.
- **Consent (Art. 6(1)(a)):** where we ask for it, and you can withdraw it at any time.

Photos of faces can be special-category data in some places. We use them only to provide the feature you ask for, we do not create biometric identifiers from them, and we remove their location metadata before storing them.

## 4. How we use information

- Generate images in the style you choose
- Check content for safety and legal compliance
- Review generated images for quality
- Check requests and prevent abuse
- Run subscriptions and apply usage limits
- See which countries people use the app in
- Run and maintain our servers
- Fix crashes and errors
- Answer support requests and follow the law

We do not sell your personal information, we do not train our own AI models on your photos, and we do not share your information with advertisers.

## 5. AI and content checks

Third-party AI models create the images, and Sightengine checks uploads for content that is not allowed. The results are not always accurate. If you think an image was created or blocked by mistake, contact us at funnyfyapp@gmail.com.

## 6. Who we share information with

We share information only with the service providers below, and only so they can do their part of the service:

- **Replicate:** image generation. Receives your photo; deletes generated images after one hour.
- **Sightengine:** content checks on uploaded photos and generated images.
- **Google Drive (EMK Studios account):** storage of the generated image copies used for quality review.
- **RevenueCat:** subscription management. Receives your anonymous ID and purchase records.
- **Google Play:** billing.
- **Supabase:** our database. Stores your anonymous ID, usage, subscription status, country and stored photos.
- **Vercel:** server hosting. Receives your requests and IP address, and provides the country code.
- **Sentry:** crash reports, if enabled.
- **Expo:** app building and updates.

We may also share information when the law requires it, to protect our rights and users or to investigate fraud or abuse, and in a merger, acquisition or sale of assets. We do not sell personal information or share it for cross-context behavioral advertising, as those terms are used in the CCPA/CPRA.

## 7. International transfers

Our providers may process data outside your country, including outside the EEA and UK. Where required, we rely on Standard Contractual Clauses or another lawful transfer mechanism.

## 8. How long we keep information

- **Uploaded photo (stored):** kept until you ask us to delete it. Location metadata is removed before storage.
- **Generated image (Replicate):** deleted automatically one hour after creation.
- **Generated image copy (Google Drive):** kept for quality review, then deleted by us. No fixed timeline.
- **Anonymous ID, usage, subscription status and country (Supabase):** kept while you use the app. Deleted within 30 days of a verified request.
- **IP address and security records:** kept only as long as needed for security and abuse prevention. Short-lived rate-limit records are removed regularly.
- **Crash reports:** kept under our crash-reporting provider's settings.
- **Billing and purchase records:** kept for as long as tax and accounting law requires.

## 9. Your rights

Depending on where you live, you may have the right to:

- Ask for a copy of the personal information we hold about you
- Ask us to correct it
- Ask us to delete it
- Object to or restrict some processing
- Withdraw consent
- Complain to your data-protection authority

To make a request, email funnyfyapp@gmail.com and include your anonymous ID, which you can copy from the app's menu. **Uninstalling the app does not delete information we already hold.** Send us a deletion request to remove it.

## 10. California privacy rights (CCPA/CPRA)

California residents have the right to know what personal information we hold, to ask us to delete or correct it, and not to be treated differently for using these rights. We do not sell or share personal information as those terms are defined. To use your rights, contact funnyfyapp@gmail.com.

## 11. Children

FunnyFy is not for children under 13, or the higher minimum age in your country. We do not knowingly collect information from children. If you think a child has used the app, contact funnyfyapp@gmail.com and we will delete the information.

## 12. Security

We use HTTPS, authenticated APIs and access controls. No system is completely secure, but we work to protect your information.

## 13. Data breaches

If a breach affects your personal information, we will tell you and the relevant authorities as the law requires.

## 14. Changes to this policy

We may update this policy. When we do, we change the "Last updated" date. For major changes, we will tell you in the app.

## 15. Contact

EMK Studios, FunnyFy
Email: funnyfyapp@gmail.com

If you have questions about this policy or how we handle your data, contact us at the address above.

---

*This document explains our practices. It is not legal advice. Have a lawyer review it before you rely on it for legal compliance.*
