# HelpNearby — One-click Node.js + JSON version

A simple browser-based academic prototype for coordinating community assistance. It uses Node.js built-in modules and stores project data in `data/db.json`.

## Run it (easiest way)
1. Install Node.js 18 or newer once: https://nodejs.org/
2. Extract this ZIP.
3. Open the extracted `HelpNearby` folder.
4. Double-click **Run_HelpNearby.bat**.
5. A terminal window and Chrome should open. The launcher normally uses `http://localhost:2000`; if port 2000 is already in use, close the other server and run the launcher again.

To stop the server, close the **HelpNearby Server** terminal window.

## Optional: run from VS Code
Open the `HelpNearby` folder (the one containing `server.js`) and run:

```bash
node server.js
```

No `npm install`, MySQL, `.env`, Maven, Java, or Electron is required.

## Demo workflow
1. On the home page, choose **Join community** and register as a Requester with a name, email, phone number and password (8+ characters).
2. Create an emergency case. Select Blood, Ambulance or another assistance type. Blood group, ambulance pickup and destination details can be entered in the form.
3. Log out. Register a separate account as a Helper using a different email address.
4. Open **Available tasks** and accept a task.
5. In **My tasks**, the Helper can see the Requester's name, phone and email and contact them by phone/email.
6. Log out and sign back in as the Requester. **My cases** refreshes automatically every 8 seconds; it also has a manual Refresh button. The Requester can see the assigned Helper's name, phone, email and task status.
7. Open **Admin** in the top navigation to sign in to the admin console and monitor cases/tasks. Admin can reopen a task for reassignment.

## Admin demo account
- Email: `admin@helpnearby.local`
- Password: `ChangeMe123!`

Change this default password before showing the project to anyone outside your class. The demo password is seeded into the local JSON database the first time the server runs.

## How requester-helper coordination works
Accepting a task assigns it to the Helper in the database. After that, the Helper's dashboard displays the Requester's contact information, while the Requester's case page displays the assigned Helper's contact information. They coordinate directly using phone/email links. The website tracks the task status; it does not itself call, text, dispatch an ambulance, contact a blood bank, or verify that assistance was delivered.

## Data and limitations
- User accounts, cases and tasks are stored in `data/db.json`.
- Passwords are hashed using Node.js `crypto.scrypt`.
- Sessions are held in server memory and are cleared when the server stops; users can log in again.
- This JSON storage setup is intended for a single-computer academic demonstration, not production or multiple concurrent servers.
- HelpNearby is not an emergency service. For a real emergency in Bangladesh, call 999.
