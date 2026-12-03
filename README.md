# Daily Work Tracker: setup on Supabase + Vercel

- **Supabase** (free): staff logins and the database where every log is stored.
- Staff sign in with **name + password**. No email address is needed.
- **Vercel** (free): hosts the website at a link like `https://your-tracker.vercel.app`.

Setup takes about 20 minutes. No coding is needed: you copy and paste.

---

## Step 1: Create the database (Supabase)

1. Go to https://supabase.com, sign up, and click **New project**.
   Choose a name (e.g. `work-tracker`), set a database password (save it somewhere safe), and pick the region closest to your office (e.g. Mumbai). Wait about 2 minutes while it's created.
2. In the left menu open **SQL Editor** and click **New query**.
3. Open `supabase.sql` from this folder, copy **everything**, paste it into the editor and click **Run**. You should see "Success".
4. Open **Project Settings → API** (or **Connect** at the top). Copy two values:
   - **Project URL** (looks like `https://abcd1234.supabase.co`)
   - **anon public** key (a long text starting with `eyJ…`, or `sb_publishable_…`)
   Do **not** use the `service_role` / secret key.
5. Open `config.js` in this folder and paste those two values in place of `YOUR-PROJECT-ID…` and `YOUR-ANON-PUBLIC-KEY`. Change `COMPANY_NAME` too if you like. Save the file.
6. **Required for name + password login:** open **Authentication → Sign In / Providers → Email**. Keep **Email** enabled, turn **Confirm email OFF**, and click **Save**.
   (Behind the scenes each name becomes an internal login id such as `ravi.kumar@worklog.internal`. No email is ever sent, so confirmation must be off.)

## Step 2: Put the website online (Vercel)

**Option A: from your computer (easiest).** This needs Node.js (https://nodejs.org, LTS version).
Open PowerShell **inside this tracker folder** (in File Explorer, open the folder, type `powershell` in the address bar and press Enter), then run:

```powershell
npx.cmd vercel --prod
```

Use `npx.cmd`, not plain `npx`: on many Windows PCs, plain `npx` fails with "running scripts is disabled on this system".

The first time, it asks you to log in to Vercel (create a free account) and asks a few questions. Press Enter to accept the defaults. At the end it prints your live link, e.g. `https://work-tracker.vercel.app`.

To publish changes later, run the same command again.

**Option B: through GitHub.** Upload this folder to a GitHub repository, then on https://vercel.com click **Add New → Project**, import the repository and click **Deploy** (no build settings needed).

## Step 3: Point Supabase at your link

In Supabase open **Authentication → URL Configuration** and set **Site URL** to your Vercel link, e.g. `https://work-tracker.vercel.app`.

## Step 4: Make yourself the manager

1. Open your Vercel link, click **Create an account**, and enter your name and a password (at least 8 characters).
2. In Supabase **SQL Editor**, run this line with the name you just used:
   ```sql
   update public.profiles set role = 'manager' where lower(full_name) = lower('Your Name');
   ```
3. Reload the tracker. You now see **Team board**, **By person**, **Open questions** and **Team & access**.

## Step 5: Add your team

1. Send the Vercel link to everyone. Each person clicks **Create an account** and enters their **full name** and a password. They then sign in with that same name and password.
   - Names are not case-sensitive: "Ravi Kumar" and "ravi kumar" are the same login.
   - Two people can't use the same name. The second one gets "That name is already taken" and should add a surname or an initial.
2. New accounts wait as *Waiting for approval*. In **Team & access**, a manager or admin clicks **Approve** (the person joins as an Employee) or **Reject**.
   - **Employee:** posts their own daily updates and answers questions. Can't see anyone else's.
   - **Manager / Admin** (same powers): see everyone's updates, ask questions, approve people. Neither posts updates of their own: only employees do.
   - **Remove access** blocks someone and keeps their past logs. **Restore access** undoes it.
   - **Delete user** permanently deletes the person's login (it can't be undone, and the name can be used to sign up again). Their past updates, questions and replies are **kept** and shown as "(deleted user)". Managers and admins can only be deleted from Supabase. This needs `delete-user.sql`.
3. **Making someone a manager or admin** isn't done from the website. Run one line in the Supabase SQL Editor, using their exact name:
   ```sql
   update public.profiles set role = 'manager' where lower(full_name) = lower('Their Name');
   ```
   (Use `'admin'` instead of `'manager'` for an admin, or `'employee'` to make them a normal employee again.)

That's it. The site is online 24/7 and doesn't depend on your computer.

## Email sign-in and "Forgot password?"

New accounts sign up with **full name + email + password** and sign in with **email + password**. Accounts made earlier with only a name still sign in by typing their name.

**Forgot password?** emails a reset link. Opening it shows "Choose a new password"; after saving, the person is signed in.

To make the emails actually arrive:
1. **Supabase → Authentication → URL Configuration:**
   - **Site URL:** `https://work-tracker-umber-three.vercel.app`
   - **Redirect URLs:** add `https://work-tracker-umber-three.vercel.app/**`
   Without this, the link in the email opens `localhost` and fails.
2. **Set up your own email sender (SMTP).** Supabase's built-in sender only delivers to the members of your Supabase team, and only a few emails per hour, so staff wouldn't get their links.
   In **Authentication → Emails → SMTP Settings**, turn on **Custom SMTP** and fill in a sender. Free options:
   - **Gmail / Google Workspace:** host `smtp.gmail.com`, port `465`, username = the address, password = an **App Password** (Google Account → Security → 2-Step Verification → App passwords).
   - **Brevo** or **Resend** (free tiers): sign up, verify your domain, and copy the SMTP host, port, username and key they give you.
   Then, in **Authentication → Rate Limits**, raise "emails per hour" if needed.
3. **Authentication → Sign In / Providers → Email:** turn **Confirm email ON** and **Secure email change OFF**, then **Save**.
   - Confirm email ON: new people and email changes must be verified by clicking a link. With it off, Supabase changes emails without checking them.
   - Secure email change OFF: otherwise Supabase also waits for a click at the *old* address, which for name-only accounts doesn't exist.
4. Run `link-email.sql` in the SQL Editor (Ctrl+A, then Run). It copies each verified email into Team & access.

**Making older name-only accounts link their email:** set `REQUIRE_EMAIL_LINK: true` in `config.js` and redeploy. Do this only after steps 1–4.
- After signing in with their name, each such person sees **Link your email** and can't continue until they verify it.
- Once verified, they sign in with the email.
- Team & access shows "email not linked yet" next to anyone still left. The last query in `link-email.sql` lists them too.

**Doing it for someone by hand** (no verification email): run this in the SQL Editor, using the name they sign in with:
```sql
update auth.users set email = 'ravi@company.com' where email = 'ravi.kumar@worklog.internal';
update public.profiles set email = 'ravi@company.com' where email = 'ravi.kumar@worklog.internal';
```
After that they sign in with the email instead of the name.

## Passwords

- **Only the person themselves can change their password**: with **Change password** at the top of the page, or with **Forgot password?** on the sign-in page. Managers and admins can't reset anyone's password.
- **If an older name-only account forgets its password,** the owner of the Supabase account can set a temporary one in the SQL Editor. Use the person's sign-in name, as shown in Team & access, plus `@worklog.internal`:
  ```sql
  update auth.users set encrypted_password = extensions.crypt('TempPass123', extensions.gen_salt('bf'))
  where email = 'their.name@worklog.internal';
  ```
  Tell them the temporary password and ask them to change it right away.

---

## What is saved, and where

- Every update, question and reply is stored in your Supabase database.
- Editing an update automatically keeps the earlier version (table `update_revisions`). Managers see "edited 2×" and can open the earlier versions.
- **Nobody can delete a log from the website.** Only you can, from the Supabase dashboard.
- Updates posted after their day are marked **late**.
- **Download CSV** (Team board, or My history for employees) exports any date range for Excel.
- You can also browse everything in Supabase → **Table Editor**.

## If sign-in says "Failed to fetch" / "Can't reach the database"

The page can't connect to Supabase at all. Check, in this order:
1. `config.js` has your **real** Project URL (`https://<something>.supabase.co`) and anon key, not the placeholders. After editing it, redeploy with `npx.cmd vercel --prod`.
2. The Supabase project is **running**: open the dashboard. If it says *Paused*, click **Restore**. A brand-new project can take a few minutes to start.
3. The office network or an ad-blocker isn't blocking `supabase.co`. Try the site on mobile data.
4. Open the site through its `https://…vercel.app` link, not by double-clicking `index.html`.

## Good to know

- **Free plan limits:** Supabase's free database (500 MB) holds many years of daily text logs for a normal-size team. A free Supabase project **pauses after 7 days with no activity**. Daily use keeps it awake; if it ever pauses, click **Restore** in the Supabase dashboard. For guaranteed uptime, upgrade Supabase to Pro.
- **Anyone with the link can create an account**, but they see nothing until a manager approves them. Set unknown sign-ups to **Disabled**.
- **If sign-up says "Setup issue: change LOGIN_DOMAIN":** Supabase rejected the internal login id. Before anyone signs up, change `LOGIN_DOMAIN` in `config.js` to a subdomain of your company's domain (e.g. `worklog.yourcompany.com`), then redeploy. Don't change it after people have signed up.
- **Backups:** export a CSV regularly (e.g. monthly). On Supabase Pro you also get daily automatic backups.
- **Custom address:** in Vercel → your project → **Settings → Domains** you can use something like `worklog.yourcompany.com`.

## Files

| File | What it is |
|---|---|
| `index.html` | The page layout and styles |
| `app.js` | The app logic (login, updates, questions, live refresh, export) |
| `config.js` | Your Supabase URL and public key; the only file you edit |
| `supabase.sql` | Database tables, access rules, edit history; run once in Supabase |
