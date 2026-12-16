# SecureLite frontend

React + Vite + Tailwind. It talks to the API in `../backend`.

## Run

```
npm install
npm run dev
```

Create `.env.local` first:

```
VITE_API_BASE_URL=http://localhost:5000
VITE_API_KEY=the secret part of API_KEYS from backend/.env
```

## Screens

* **Scans** (`#/scans`): start a scan, follow it live, triage findings, retest, export and share reports.
* **Engagements** (`#/engagements`): scope, testing window, authorization letter.
* **Activity** (`#/activity`): the audit log and its integrity check.

## Design system

Colour tokens for light and dark live in `src/index.css`; Tailwind maps them in `tailwind.config.js`.
Use the semantic names (`bg-surface`, `text-muted`, `text-critical`) rather than raw hex values.
Shared control styles: `.btn` (`-primary`, `-secondary`, `-quiet`, `-danger`, `-sm`), `.field`, `.panel`, `.link`.
Dialogs use `components/ui/Dialog.jsx`; feedback uses `useToast`.

Fonts are Source Sans 3 and Montserrat (SIL Open Font License, see `public/fonts/`), served locally. The header has a light/dark switch and an effects switch; effects start off when the system asks for reduced motion.
