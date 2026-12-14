# Workspace Desktop

Portable x64 Windows workspace built with Electron, Node.js and SQLite. Download Workspace-Portable.exe from Releases. No installer or external database server needed. The build is unsigned.

- Select a local project directory containing data/db.json to merge compatible legacy records. Keep the original directory intact. Includes local file attachments and Markdown source snapshots. No imported code is run.
- Database and daily backups live under %APPDATA%/WorkspaceDesktop. Keep separate copies of .fgos snapshots. They contain private data and are not encrypted. Credentials use Electron safeStorage and are not included in snapshots.
- Optional model requests require a provider key and model ID. Check the outbound preview before sending. Local history includes prompts and results.
- SRT export is file based. No editor automation.
- Release checks run the packaged executable on synthetic fixtures only. See verified.json and SHA256SUMS.txt on each release.

## Desktop migration (1.0.1)

Close the old app. Start the EXE, choose 复制到桌面并导入 v0.3 (or 桌面迁移), select the original project folder and check the confirmation. The app copies the portable EXE to the Desktop without replacing existing files, checks the supported records, attachments and Markdown, then reopens the database and tests a backup in memory. A local report and snapshots are available through 设置与备份 → 自动备份目录. Extra JSON fields remain in the archived original. Desktop copying and data import have separate results. No private migration data is sent to CI.
