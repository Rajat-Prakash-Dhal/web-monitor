# Pulse

Pulse is a website monitoring project I built to understand how uptime monitoring, API testing and incident logging work in practice. It started as a simple website checker and gradually grew into a small monitoring dashboard.

[Live demo](https://web-monitor-8db.pages.dev)

## Features

- Check websites for HTTP status, response time and redirects.
- Monitor the official status feeds of six popular services.
- Run automated HTTP status, response time and JSON response assertions on those feeds.
- View test reports, incident history and system logs.
- Analyse response times and export reports.
- Simulate service failures and recoveries in an isolated sandbox.

## Tech stack

React, TypeScript, Vite, JavaScript, Cloudflare Workers, Pages and D1.

## Run locally

Requires Node.js 22.19+ and npm.

```bash
git clone https://github.com/Rajat-Prakash-Dhal/web-monitor.git
cd web-monitor
npm ci
npm run dev
```

Open http://localhost:5173. The backend and database run locally using Miniflare.

To run the tests:

```bash
npm test
```

I designed Pulse to work within Cloudflare's free-tier limits by reusing scheduled API responses for assertions and keeping database usage bounded.
