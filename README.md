# PMU Industrial Training

A local web application for tracking Politeknik Mukah industrial training placements.

## ChatGPT preview

The preview and the Bob project share the same student and lecturer interface. The preview starts with fictional placements and a sample reporting form that a lecturer can review. Preview changes, including uploads, stay in that browser. Use test files in the preview. The Bob server starts with its own locally stored records and files, so edits made in the preview do not transfer automatically.

Run `node build-preview.mjs` to regenerate the preview files in `dist`. Open them through a static web server. To create a standalone demo file, run `node build-preview.mjs Demo.html` and open `Demo.html` in a modern browser.

## Open in IBM Bob

1. In IBM Bob, choose **File → Open Folder** and select the extracted `IndustrialTrainingPMU` folder.
2. Open the integrated terminal. With Node.js 20 or newer on your PATH, run `npm start` or `node server.mjs`. There are no packages to install.
3. Open [http://127.0.0.1:3080](http://127.0.0.1:3080) in your browser. Choose **Try as student** or **Try as lecturer**. Sign out before switching roles.

## Workflows

- **Student** — Select any week from the timeline to record activities at the firm and add an optional reflection. Use the Lapor Diri and Final Submissions milestones to jump to the required files. Upload PDFs or DOCX files up to 10 MB each. Check feedback and upload a corrected version when requested.
- **Lecturer / Admin** — Add a student placement, then provide the account credentials privately to the student. Search by student, matric number, or firm. Open the record to see weekly logs, download documents and approve them or request changes with feedback.
- **Progress** — Each saved weekly log and each approved document counts as one completed item. A placement reaches 100% when all weekly logs are saved and all three documents are approved. The dashboard separates pending reviews from approved documents.

## Data and access

The server listens on this computer only, at `127.0.0.1`. By default, it starts in demo mode with fictional records. Demo submissions and new placements persist in the local `data` folder. Keep demo data separate from student records. Files are stored in `data/uploads`, and placement records and document metadata are in `data/records.json`. Stop the server before making a backup of the entire directory.

For a clean local workspace, choose a new `LI_DATA_DIR`, set `LI_DEMO=0` and set `LI_ADMIN_PASSWORD` to a unique password of at least 12 characters before the first launch. The initial lecturer username defaults to `lecturer` and can be set with `LI_ADMIN_USERNAME` before the first launch. Keep environment secrets and the data directory outside source control. Set `PORT` to run a second instance on a different local port.

For access from students’ devices, the institution will need a deployment with HTTPS, managed accounts and access controls, restricted document storage, and a backup and retention policy. The included server is configured for a single local instance.
