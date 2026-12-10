# Day35 – Student Subject Discovery UI

## Files
- `frontend/src/pages/SubjectsPage.tsx`
- `frontend/src/pages/SubjectsPage.css`

## Changes
- STUDENT page title becomes **Khám phá môn học**.
- Clarifies that seeing a subject in the catalogue does not mean the student is enrolled in a class.
- Hides administrative-style subject statistics for STUDENT.
- Uses a compact two-column subject-card layout on desktop and one column on narrow screens.
- Removes internal database ID from student cards; keeps it for ADMIN/TEACHER.
- Keeps the existing `SubjectDocumentsWidget` and its access behavior.
- Leaves ADMIN and TEACHER UI and actions unchanged.

## Not changed
- No database migration.
- No backend route or API contract changes.
- No class enrollment or document permission changes.
- No fabricated joined/not-joined badge: the current `/subjects` response used by this page does not include student enrollment state.

## Install (PowerShell)
```powershell
cd F:\DATN-LMS_Study

Copy-Item .\frontend\src\pages\SubjectsPage.tsx .\frontend\src\pages\SubjectsPage.tsx.day35.bak
Copy-Item .\frontend\src\pages\SubjectsPage.css .\frontend\src\pages\SubjectsPage.css.day35.bak

Expand-Archive `
  -Path "$HOME\Downloads\Day35-Student-Subject-Discovery-Patch.zip" `
  -DestinationPath "." `
  -Force

cd .\frontend
npm run build
```

After build succeeds, sign in as STUDENT and hard-refresh the browser (`Ctrl + F5`). Also verify ADMIN and TEACHER pages remain unchanged.
