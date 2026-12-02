# Vercel deployment

This app uses Vercel serverless functions and does not require accounts or persistent file storage. The GitHub repository is connected to the production Vercel project.

Deploy from this checkout with `npx vercel --prod`, or push a commit to `main` for the connected project to build it.

To enable optional donations, configure `STRIPE_SECRET_KEY` in the Vercel project settings. Weather features remain available without Stripe.
