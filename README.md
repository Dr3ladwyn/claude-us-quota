# Claude US Quota (Orca Desktop Plugin)

Worker-backed sidebar panel plugin for Orca Desktop (`orca-plugin.json`, manifest v2) that fetches Claude Max US quota counters in the Node worker (bypassing iframe CSP) and refreshes every 60 seconds.

## Install in Orca Desktop

1. Install via Git URL in Orca Desktop → Plugins:
   `https://github.com/Dr3ladwyn/claude-us-quota.git`
2. Approve the `settings:own` capability when prompted.
3. Open **Settings → Plugins → Claude US Quota** and set **Quota JSON URL**.
4. Open **Claude US Quota** in the right sidebar.
