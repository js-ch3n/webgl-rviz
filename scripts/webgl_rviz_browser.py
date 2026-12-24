"""Browser launch for WSL and desktop Linux."""
from ipaddress import IPv4Address
import os
from pathlib import Path
import shutil
import subprocess


DEFAULT_BIND_ADDRESS = "0.0.0.0"


def bind_ipv4(value):
    address = IPv4Address(value)
    if address.is_unspecified:
        return str(address)
    if not address.is_private or address.is_reserved or address.is_multicast:
        raise ValueError('Use 0.0.0.0 or a private local IPv4 address such as 192.168.1.20.')
    return str(address)


def browser_address(bind_address):
    return '127.0.0.1' if bind_address=='0.0.0.0' else bind_address


def show_viewer(port, auto_open, bind_address=DEFAULT_BIND_ADDRESS):
    url = 'http://%s:%d/' % (browser_address(bind_address),port)
    print('Web RViz  '+url, flush=True)
    if bind_address=='0.0.0.0':
        print('Listening on all IPv4 interfaces. Use this machine’s IPv4 address from another device.',flush=True)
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
