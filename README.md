This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Windows: always-open localhost (auto-start on login)

If you want to be able to open `http://localhost:3000` immediately after you turn on your PC, install a Windows Scheduled Task that starts the app automatically on logon.

Recommended (more stable): production server

```powershell
powershell.exe -ExecutionPolicy Bypass -File scripts\install-startup-task.ps1 -Mode prod
```

Alternative (hot reload): dev server

```powershell
powershell.exe -ExecutionPolicy Bypass -File scripts\install-startup-task.ps1 -Mode dev
```

Useful commands:

- Check if it’s running: `powershell.exe -ExecutionPolicy Bypass -File scripts\status-local.ps1`
- Start manually: `powershell.exe -ExecutionPolicy Bypass -File scripts\start-local.ps1 -Mode dev|prod`
- Stop (port 3000): `powershell.exe -ExecutionPolicy Bypass -File scripts\stop-local.ps1`
- Remove auto-start: `powershell.exe -ExecutionPolicy Bypass -File scripts\uninstall-startup-task.ps1`

## Windows: daily vehicle price sync at 10:00

If you want vehicle list prices in the Araçlar menu to refresh automatically every day at 10:00, install the daily sync task:

```powershell
powershell.exe -ExecutionPolicy Bypass -File scripts\install-daily-vehicle-price-sync-task.ps1 -Time 10:00 -Mode prod
```

This task:

- ensures the local app is running on port 3000
- calls `POST /api/vehicle-prices/sync`
- carries forward missing prices for the same day when needed
- if the app starts after 10:00 and today’s sync has not run yet, it triggers the same-day sync in background automatically

Useful commands:

- Run once manually: `powershell.exe -ExecutionPolicy Bypass -File scripts\run-daily-vehicle-price-sync.ps1 -Mode prod`
- Remove daily sync: `powershell.exe -ExecutionPolicy Bypass -File scripts\uninstall-daily-vehicle-price-sync-task.ps1`

Notes:

- Ensure `.env.local` has `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`, otherwise the app will throw at runtime.
- If dev mode ever fails with a Windows “file in use / os error 32” issue, use prod mode for always-on, or run `scripts\stop-local.ps1` then delete `.next` + `.turbo`.

If you cannot install a Scheduled Task due to permissions (0x80070005), use the Startup folder shortcut instead (no admin needed):

```powershell
powershell.exe -ExecutionPolicy Bypass -File scripts\install-startup-shortcut.ps1 -Mode prod -OpenBrowser
```

Remove it:

```powershell
powershell.exe -ExecutionPolicy Bypass -File scripts\uninstall-startup-shortcut.ps1
```

## Vehicle price sync (GitHub Actions)

This repo includes a scheduled workflow that calls the app endpoint to sync daily list prices into Supabase.

- Workflow: `.github/workflows/vehicle-prices-sync.yml`
- Endpoint: `POST /api/vehicle-prices/sync`

Required GitHub repo secrets:

- `VEHICLE_PRICE_SYNC_URL`: full URL to the deployed endpoint, e.g. `https://<your-domain>/api/vehicle-prices/sync`
- `VEHICLE_PRICE_SYNC_KEY`: shared secret sent as `x-sync-key` header (recommended)

Recommended deployment env var:

- `VEHICLE_PRICE_SYNC_KEY`: set the same value in your hosting provider so the endpoint requires authentication.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
