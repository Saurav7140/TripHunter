// Builds the setup wizard from the packaged app (run `electron-forge package` first) with Inno Setup 6.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const iscc = [
  join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Inno Setup 6', 'ISCC.exe'),
  join(process.env['ProgramFiles(x86)'] ?? '', 'Inno Setup 6', 'ISCC.exe'),
  join(process.env.ProgramFiles ?? '', 'Inno Setup 6', 'ISCC.exe'),
].find(existsSync);
if (!iscc)
  throw new Error(
    'Inno Setup 6 not found. Install it: winget install JRSoftware.InnoSetup',
  );
execFileSync(iscc, [`/DAppVersion=${version}`, 'installer/TripHunter.iss'], {
  stdio: 'inherit',
});
