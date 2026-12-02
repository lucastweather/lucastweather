# Lucast Weather

Lucast Weather runs on Vercel. Forecasts, radar, alerts, cameras, and all other app features are free. Donations are optional and are processed by Stripe; visitors do not need accounts.

## Deploy

The GitHub repository is connected to the Vercel project. Push changes to `main` to deploy, or run `npx vercel --prod` from this checkout.

Set `STRIPE_SECRET_KEY` in the Vercel project environment to enable one-time and monthly donations. The rest of the app works without Stripe configuration.

## Local development

```sh
npm install
npm run dev
```
