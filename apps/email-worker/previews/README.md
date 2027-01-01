# ZEAL 25.0 email previews

These standalone HTML files use dummy student details and the same Jinja templates as the worker. They do not access PostgreSQL, Redis, or an email provider.

From the repository root, regenerate the six previews with:

```powershell
python apps/email-worker/render_previews.py
```

Open `index.html` in this folder to inspect registration confirmation, approval, rejection, event reminder, rescheduling, and cancellation.
