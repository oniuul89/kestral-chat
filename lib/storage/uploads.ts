import fs from 'node:fs';
import path from 'node:path';

export function getUploadsDir(): string {
  const base = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(process.cwd(), '.data');
  const dir = path.join(base, 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
