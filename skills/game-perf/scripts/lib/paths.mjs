// File paths as they are written into output: no absolute path of this machine, no user name.

import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const under = (file, dir) => file === dir || file.startsWith(dir + path.sep);

/** `file` relative to the folder `base`; where that would lead through the home folder, "~/...". */
export function relativePath(file, base, home = os.homedir()) {
  const absolute = path.resolve(file);
  if (under(absolute, home) && !under(path.resolve(base), home)) return `~${absolute.slice(home.length)}`;
  return path.relative(base, absolute) || '.';
}

/** A copy of `value` in which the home folder is written "~", in every string. */
export function hideHome(value, home = os.homedir()) {
  if (home.length < 2) return value;
  // As a path, with forward slashes, and as it stands in a file: URL.
  const forms = [...new Set([home, home.replaceAll('\\', '/'), pathToFileURL(home).pathname.replace(/^\/(?=\w:)/, '')])];
  const clean = (item) => {
    if (typeof item === 'string') return forms.reduce((text, form) => text.replaceAll(form, '~'), item);
    if (Array.isArray(item)) return item.map(clean);
    if (item === null || typeof item !== 'object') return item;
    return Object.fromEntries(Object.entries(item).map(([key, entry]) => [key, clean(entry)]));
  };
  return clean(value);
}
