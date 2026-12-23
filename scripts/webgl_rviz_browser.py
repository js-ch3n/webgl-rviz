"""Browser launch for WSL and desktop Linux. Only opens the loopback viewer."""
import os
from pathlib import Path
import shutil
import subprocess


def show_viewer(port, auto_open):
    url = 'http://127.0.0.1:%d/' % port
    print('Web RViz  '+url, flush=True)
    if not auto_open:
        return
    try:
        cmd = shutil.which('cmd.exe') or '/mnt/c/Windows/System32/cmd.exe'
        if Path(cmd).is_file() and ('WSL_INTEROP' in os.environ or 'microsoft' in os.uname().release.lower()):
            subprocess.Popen([cmd,'/d','/c','start','',url],cwd=str(Path(cmd).parent))
            return
        if (os.getenv('DISPLAY') or os.getenv('WAYLAND_DISPLAY')) and shutil.which('xdg-open'):
            subprocess.Popen(['xdg-open',url])
            return
    except OSError as exc:
        print('Browser launch failed:',exc,flush=True)
    print('Open the URL above in your browser.',flush=True)
