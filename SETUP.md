# HWK Job Coach kit site: setup

This small site delivers the kit automatically after every sale. It runs on its own Netlify project (hwk-job-kit), so it can't break hwkholdings.com. Customers see it at hwkholdings.com/jobs/kit.

## How it works

1. A buyer pays through a Stripe Payment Link (in pounds) and is sent to hwkholdings.com/jobs/kit/welcome.
2. Stripe tells this site about the sale (webhook). The site creates a licence key (HWK-XXXX-XXXX-XXXX-XXXX), saves the buyer and sends the welcome email through Resend.
3. The welcome page finds the order and opens the kit straight away, even if the webhook is a few seconds behind.
4. Each key works on 3 devices. A full refund or a dispute switches the key off automatically.
5. Each buyer's copy of the instructions has their email at the top and a hidden buyer code. To trace a leaked copy: save it as a text file, run `node scripts/trace.mjs leaked.txt`, then find the record starting `lic/<code>` in Netlify Blobs (store "kit-customers").
6. Support page: /jobs/kit/admin.html. Paste the ADMIN_TOKEN and a customer's key to look up, reset devices, resend the welcome email, or switch a key off and on.

Nothing here uses n8n.

## Updating the kit

Edit the files in `kit-files/` and push. Bump the version number at the top of the instructions file. Buyers see the new version next time they open their kit. Keep the instructions under 8,000 characters so they fit ChatGPT.

## One-time setup

### 1. GitHub
Keep this repo private. The kit content is in it.

### 2. Netlify environment variables
hwk-job-kit > Project configuration > Environment variables > Add a variable > Import from a .env file. Paste the contents of hwk-job-kit.env after filling in the three Stripe and Resend values.

### 3. Netlify visitor access
hwk-job-kit > Project configuration > Security (or Access & security) > Visitor access. Production must be open to everyone.

### 4. Resend
Domains > Add domain > `mail.hwkholdings.com`, region Ireland. Add the DNS records it shows wherever hwkholdings.com's DNS lives. Then API keys > Create (Sending access) and put it in RESEND_API_KEY.

### 5. Stripe (do it all in test mode first)
1. Settings > Business > Public details: add the terms URL https://hwkholdings.com/jobs/terms and the privacy URL https://hwkholdings.com/jobs/privacy.
2. Product catalogue > Add product: "HWK Job Coach Kit", one-off, £9.99 GBP.
3. Payment links > New, for that product:
   - Don't let customers change the quantity.
   - Tick "Require customers to accept your terms of service". If there's a box for custom text on that agreement, use: "I want immediate access to my kit and understand I lose my 14-day right to cancel once access starts."
   - After payment: "Don't show confirmation page", redirect to `https://hwkholdings.com/jobs/kit/welcome?session_id={CHECKOUT_SESSION_ID}` (type `{CHECKOUT_SESSION_ID}` exactly as written; Stripe fills it in).
4. Developers > API keys > Create restricted key. Permission: Checkout Sessions = Read. Put it in STRIPE_SECRET_KEY.
5. Developers > Webhooks > Add destination. URL `https://hwk-job-kit.netlify.app/api/stripe-webhook`. Events: checkout.session.completed, checkout.session.async_payment_succeeded, charge.refunded, charge.dispute.created. Put the signing secret (whsec_...) in STRIPE_WEBHOOK_SECRET.
6. Radar > Rules: if the built-in rule to block cards issued outside your country is available, switch it on, so only UK cards can buy.

### 6. Main site
Add to the top of the hwk-ai-solutions `_redirects` file:

```
/jobs/kit    /jobs/kit/    301
/jobs/kit/*  https://hwk-job-kit.netlify.app/:splat  200
```

### 7. Testing before your Netlify upgrade
Branch deploys don't use credits. Push to a branch called `test`, and Netlify builds it at `https://test--hwk-job-kit.netlify.app` (turn on branch deploys under Build & deploy > Branches if needed). For the test, point the Stripe test webhook and the Payment Link redirect at that address instead, then:
1. Buy with Stripe's test card 4242 4242 4242 4242, any future date, any CVC.
2. Check the welcome page opens the kit, and the email arrives.
3. Open the kit in a second browser with the key from the email.
4. Refund the test payment in Stripe, reload the kit and check the key is switched off.

### 8. Go live
Upgrade Netlify, deploy main, create the live Payment Link, restricted key and webhook in Stripe live mode, swap the three Stripe values for the live ones, and redeploy.
