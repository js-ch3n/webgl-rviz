"""Browser launch for WSL and desktop Linux."""
from ipaddress import IPv4Address
import os
from pathlib import Path
import shutil
import subprocess


def bind_ipv4(value):
    address = IPv4Address(value)
    if not address.is_private or address.is_unspecified or address.is_reserved or address.is_multicast:
        raise ValueError('Use a private local IPv4 address, such as 192.168.1.20.')
    return str(address)


def show_viewer(port, auto_open, bind_address='127.0.0.1'):
    url = 'http://%s:%d/' % (bind_address,port)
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
