'use strict';

if (process.platform === 'win32') {
  const cp = require('node:child_process');
  if (cp.__csWindowsHidePatched) return;
  cp.__csWindowsHidePatched = true;
  const mod = require('node:module');

  const withHide = (opts) => {
    if (opts && typeof opts === 'object') {
      return opts.windowsHide === undefined ? { ...opts, windowsHide: true } : opts;
    }
    return { windowsHide: true };
  };

  for (const name of ['spawn', 'spawnSync', 'execFileSync', 'fork']) {
    const orig = cp[name];
    if (typeof orig !== 'function') continue;
    cp[name] = function wrapped(file, args, options) {
      if (Array.isArray(args)) {
        return orig.call(this, file, args, withHide(options));
      }
      if (args && typeof args === 'object') {
        return orig.call(this, file, withHide(args));
      }
      return orig.call(this, file, args, withHide(options));
    };
  }

  const origExecFile = cp.execFile;
  if (typeof origExecFile === 'function') {
    cp.execFile = function wrapped(file, args, options, callback) {
      if (typeof args === 'function') {
        return origExecFile.call(this, file, { windowsHide: true }, args);
      }
      if (Array.isArray(args)) {
        if (typeof options === 'function') {
          return origExecFile.call(this, file, args, { windowsHide: true }, options);
        }
        return origExecFile.call(this, file, args, withHide(options), callback);
      }
      if (args && typeof args === 'object') {
        return origExecFile.call(this, file, withHide(args), options);
      }
      return origExecFile.call(this, file, { windowsHide: true });
    };
  }

  for (const name of ['exec', 'execSync']) {
    const orig = cp[name];
    if (typeof orig !== 'function') continue;
    cp[name] = function wrapped(command, options, callback) {
      if (typeof options === 'function') {
        return orig.call(this, command, { windowsHide: true }, options);
      }
      if (callback !== undefined) {
        return orig.call(this, command, withHide(options), callback);
      }
      return orig.call(this, command, withHide(options));
    };
  }

  if (typeof mod.syncBuiltinESMExports === 'function') {
    mod.syncBuiltinESMExports();
  }
}
