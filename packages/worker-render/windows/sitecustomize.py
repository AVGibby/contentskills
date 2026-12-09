import sys

if sys.platform == "win32":
    import subprocess

    if not getattr(subprocess, "_cs_silent_patched", False):
        subprocess._cs_silent_patched = True
        _orig_init = subprocess.Popen.__init__
        _CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
        _CREATE_NEW_CONSOLE = getattr(subprocess, "CREATE_NEW_CONSOLE", 0x00000010)

        def _silent_init(self, *args, **kwargs):
            flags = kwargs.get("creationflags", 0) or 0
            if not (flags & _CREATE_NEW_CONSOLE):
                kwargs["creationflags"] = flags | _CREATE_NO_WINDOW
            return _orig_init(self, *args, **kwargs)

        subprocess.Popen.__init__ = _silent_init
