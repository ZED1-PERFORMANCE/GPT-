# Workspace Desktop

Portable x64 Windows workspace built with Electron, Node.js and SQLite. Download Workspace-Portable.exe from Releases. No installer or external database server needed. The build is unsigned.

- Select a local project directory containing data/db.json to merge compatible legacy records. Keep the original directory intact. Includes local file attachments and Markdown source snapshots. No imported code is run.
- Database and daily backups live under %APPDATA%/WorkspaceDesktop. Keep separate copies of .fgos snapshots. They contain private data and are not encrypted. Credentials use Electron safeStorage and are not included in snapshots.
- Optional model requests require a provider key and model ID. Check the outbound preview before sending. Local history includes prompts and results.
- SRT export is file based. No editor automation.
- Release checks run the packaged executable on synthetic fixtures only. See verified.json and SHA256SUMS.txt on each release.
