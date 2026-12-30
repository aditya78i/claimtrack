# ClaimTrack

ClaimTrack lets employees scan receipts, submit expenses from a browser or phone, and track reimbursement decisions. Managers review claims and approve or reject them from the web dashboard.

If a phone loses its connection just after the server accepts a claim, the app retries with the same draft ID. The manager still sees one claim and can record one decision.

**React • React Native • TypeScript • FastAPI • PostgreSQL • Tesseract OCR • S3 • Docker**

![ClaimTrack manager dashboard with synthetic expenses](docs/dashboard.png)

## 1. Run the project on Windows

1. [Download the ZIP](https://github.com/aditya78i/claimtrack/archive/refs/heads/main.zip) and extract it, or run `git clone https://github.com/aditya78i/claimtrack.git`. Open the folder containing `compose.yaml`.
2. Start [Docker Desktop](https://www.docker.com/products/docker-desktop/) with Linux containers.
3. Double-click **start.cmd**. It creates random local passwords once, builds the React client and FastAPI service, starts PostgreSQL and opens [localhost:8000](http://localhost:8000). The first build downloads dependencies.
4. Choose **Employee** and enter the demo password shown in the command window. You can find it again under `DEMO_PASSWORD` in the local `.env` file.

For PowerShell, macOS or Linux, the equivalent commands from the project root are below. The setup script needs Python 3. Use `python3` if that is the command on your system.

```sh
python scripts/setup.py
docker compose up -d --build --wait
```

| Demo role | Email | What to try |
|---|---|---|
| Employee | employee@claimtrack.test | Submit a receipt and follow its status |
| Manager | manager@claimtrack.test | Review assigned expenses and decide |
| Second employee | isha@claimtrack.test | Verify another employee's claims are hidden |

The demo accounts share the locally generated password. Use fictional data. The seed runs only on a fresh database with `SEED_DEMO=1`. Changing the demo password in the file later does not reset existing accounts.

## 2. Walk through a claim

1. Click **New claim** and select [the included sample receipt](docs/sample-receipt.jpg).
2. Check that the scan shows Harbour Cafe, ₹1,560.50 and 25 June 2026. Edit mistakes, choose Meals and submit.
3. Sign out. Sign in as Manager, search for Harbour Cafe and open the expense. Review the full receipt, then approve it or reject it with a reason.
4. Sign in as the employee again. Open the claim to see who recorded the decision, when and why.
5. To test concurrent decisions, open one pending claim in two manager tabs. Approve in the first and reject in the second. Only the first decision should be stored.

The API reference is at [localhost:8000/docs](http://localhost:8000/docs). To stop the stack while retaining its named volumes, run `docker compose down`. To investigate a failed start, run `docker compose ps` and `docker compose logs app db`.

## 3. Run the mobile app

The employee app uses Expo SDK 54. Use a compatible Expo Go client or a development build. Use Node.js 22.14+ or 24. The web dashboard handles manager reviews.

1. Start the Docker stack. On an Android emulator the app defaults to `http://10.0.2.2:8000`.
2. For a physical phone, put your PC and phone on a trusted private Wi-Fi network. Set `BIND_ADDRESS=0.0.0.0` in the root `.env`, then run `docker compose up -d`. This exposes the demo on the LAN. Use sample data only. Restore `127.0.0.1` and rerun Compose when finished.
3. Run `ipconfig` on Windows. Use your computer's Wi-Fi IPv4 address to create `mobile/.env` with a line like `EXPO_PUBLIC_API_URL=http://192.168.1.50:8000`. Check that the phone can open the same address followed by `/api/health`. For an iOS simulator on the host, use `http://127.0.0.1:8000` instead.
4. Run these commands from the repository root and open the project in Expo.

```sh
cd mobile
npm ci
npm start
```

5. Sign in online once as an employee. Turn off the network, choose a receipt, enter the details manually and submit. Check the queued item, reconnect, and tap **Sync now**. The queue also retries on foreground entry and every 30 seconds while active. Drafts require explicit submission.
6. The local queue is scoped to server and email. On expiry, sign out and sign in again to the same account. A pending item stays on the phone until acknowledged or removed. Check server history before discarding a queued claim.

SecureStore holds the session. Receipts and draft fields use the local app directory and SQLite. They persist across sign-outs and are not separately encrypted. Avoid shared phones and real financial documents for this prototype.

## 4. Understand the implementation

| Component | Start reading here | Responsibility |
|---|---|---|
| React dashboard | [web/src/main.tsx](web/src/main.tsx) | Capture, search, status totals, receipt preview, activity, approvals |
| Expo app | [mobile/App.tsx](mobile/App.tsx) | Camera, local drafts and foreground sync |
| Retry queue | [mobile/src/queue.ts](mobile/src/queue.ts) | Amount validation and acknowledgement |
| FastAPI | [backend/app/main.py](backend/app/main.py) | Authorization, validation, claim submission and review |
| SQLAlchemy | [backend/app/db.py](backend/app/db.py) | Users, sessions, claims and event records |
| Receipt service | [backend/app/receipts.py](backend/app/receipts.py) | Image checks, OCR, local and private S3 storage |

**How duplicates are avoided.** The client creates one UUID for each draft. PostgreSQL enforces uniqueness on employee ID plus draft ID. A replay with the same data returns the saved claim. Reusing the ID with different content returns HTTP 409. Two different draft IDs for the same receipt are separate claims.

**How decisions work.** A single SQL update checks manager ID and pending status. The status change and activity event commit together. A second decision gets HTTP 409. Managers see their assigned claims only. Employees can see their own receipts only.

**How the scan works.** Tesseract reads text locally. The parser suggests the vendor, a numeric date and a labelled total. Scans can be wrong, so the employee verifies every field. Amounts are stored in integer paise. Use JPEG, PNG or WebP up to 6 MB and 20 MP. The mobile app resizes photos before uploading.

## 5. Configure storage and accounts

Local storage is the default and requires no AWS account. To exercise S3, use a dedicated private bucket with public access blocked. Set `S3_BUCKET` and `AWS_REGION` before the first seed. Use a workload role or temporary credentials supplied at runtime. Grant the app object read and write access only to the dedicated bucket. The app returns bytes after checking access and does not use public URLs. Switching storage later requires migrating existing objects. S3 use may incur charges.

To use separate credentials, start with a fresh database and `SEED_DEMO=0`. Create a manager before creating an employee. Enter passwords at the interactive prompts.

```sh
docker compose exec app python -m app.account "Demo Manager" reviewer@example.test
docker compose exec app python -m app.account "Demo Employee" staff@example.test --manager reviewer@example.test
```

## 6. Run automated checks

The API tests require Python 3.12, Tesseract with English data and DejaVu Sans. On Linux, the system packages are `tesseract-ocr`, `tesseract-ocr-eng` and `fonts-dejavu-core`. Use a virtual environment. For PostgreSQL, point `TEST_DATABASE_URL` at an empty disposable database using the `postgresql+psycopg://` scheme. Without it, the tests use a temporary SQLite database. S3 tests use Moto.

```sh
cd backend
python -m pip install -r requirements-test.txt -c constraints.txt
python -m pytest -q
cd ../web
npm ci
npm run build
cd ../mobile
npm ci
npm test
npm run typecheck
npx expo export --platform android
npx expo export --platform ios --output-dir dist/ios
```

For browser testing, start a fresh demo stack, install Python Playwright and its Chromium browser, then run `python scripts/smoke.py` from the root with `DEMO_PASSWORD` set in the process environment. It creates and approves a sample claim. The [GitHub Actions workflow](.github/workflows/ci.yml) includes PostgreSQL, Docker, browser and mobile checks.

## 7. Deployment notes

Hosting the source on GitHub is separate from running the application. The Docker stack runs the app locally. A public deployment needs a server with HTTPS, restricted ingress, request limits, proper secrets, backups, database migrations and a plan for privacy and deletion. Disable demo seeding and enable `COOKIE_SECURE=true` for HTTPS. This project is a portfolio prototype.
