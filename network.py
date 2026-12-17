import ctypes as c
import ipaddress
import socket
import subprocess
import sys


def unix_addresses():
    class Interface(c.Structure):
        _fields_ = [('next', c.c_void_p), ('name', c.c_char_p), ('flags', c.c_uint),
                    ('addr', c.POINTER(c.c_ubyte))]
    libc = c.CDLL(None)
    head = c.c_void_p()
    if libc.getifaddrs(c.byref(head)):
        return
    try:
        ptr = head
        while ptr:
            row = c.cast(ptr, c.POINTER(Interface)).contents
            ptr = row.next
            if row.flags & 1 and row.addr and row.addr[int(sys.platform == 'darwin')] == socket.AF_INET:
                name = row.name.decode(errors='replace')
                yield socket.inet_ntoa(bytes(row.addr[4:8])), name
    finally:
        libc.freeifaddrs(head)


def windows_addresses():
    class Adapter(c.Structure):
        _fields_ = [('alignment', c.c_uint64), ('next', c.c_void_p), ('name', c.c_char_p),
                    ('first', c.c_void_p), ('other', c.c_void_p * 5), ('friendly', c.c_wchar_p),
                    ('physical', c.c_byte * 8), ('length', c.c_uint), ('flags', c.c_uint),
                    ('mtu', c.c_uint), ('kind', c.c_uint), ('status', c.c_uint)]
    class Address(c.Structure):
        _fields_ = [('alignment', c.c_uint64), ('next', c.c_void_p), ('addr', c.POINTER(c.c_ubyte))]
    size = c.c_ulong(15000)
    while True:
        data = c.create_string_buffer(size.value)
        result = c.windll.iphlpapi.GetAdaptersAddresses(socket.AF_INET, 0, None, data, c.byref(size))
        if result != 111:
            break
    if result:
        return
    ptr = c.addressof(data)
    while ptr:
        row = c.cast(ptr, c.POINTER(Adapter)).contents
        ptr = row.next
        addr = row.first
        while row.status == 1 and addr:
            entry = c.cast(addr, c.POINTER(Address)).contents
            kind = {6:' (유선 LAN)', 71:' (Wi-Fi)'}.get(row.kind, '')
            yield socket.inet_ntoa(bytes(entry.addr[4:8])), row.friendly + kind
            addr = entry.next


def hardware_names():
    try:
        ports = subprocess.run(['/usr/sbin/networksetup', '-listallhardwareports'],
                               capture_output=True, text=True, check=True, timeout=1).stdout
    except (OSError, subprocess.SubprocessError, UnicodeError):
        return {}
    names = {}
    for block in ports.split('\n\n'):
        fields = dict(line.split(': ', 1) for line in block.splitlines() if ': ' in line)
        if 'Device' in fields and 'Hardware Port' in fields:
            names[fields['Device']] = fields['Hardware Port']
    return names


def adapters(*, names=False):
    ranges = [ipaddress.ip_network(net) for net in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16')]
    rows = windows_addresses() if sys.platform == 'win32' else unix_addresses()
    labels = hardware_names() if names and sys.platform == 'darwin' else {}
    return {ip:labels.get(name, name) for ip, name in rows if any(ipaddress.ip_address(ip) in net for net in ranges)}
